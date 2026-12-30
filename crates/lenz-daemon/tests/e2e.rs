//! Prueba de punta a punta: lanza el binario real del daemon con un endpoint propio,
//! crea una sesión, lee su salida, se desconecta y verifica que la sesión sobrevive.

use std::{
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

use lenz_protocol::{
    frame, paths, transport, ClientMessage, Event, Request, Response, ServerMessage, SessionInfo,
};
use tokio::io::{ReadHalf, WriteHalf};

const TIMEOUT: Duration = Duration::from_secs(20);

struct Client {
    rd: ReadHalf<transport::Stream>,
    wr: WriteHalf<transport::Stream>,
    next_id: u64,
}

impl Client {
    async fn connect() -> Self {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            match transport::connect().await {
                Ok(stream) => {
                    let (rd, wr) = tokio::io::split(stream);
                    return Self { rd, wr, next_id: 1 };
                }
                Err(_) if Instant::now() < deadline => {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                Err(e) => panic!("no se pudo conectar al daemon: {e}"),
            }
        }
    }

    /// Envía una petición y devuelve su respuesta; acumula en `events` lo que llegue entretanto.
    async fn call(&mut self, request: Request, events: &mut Vec<Event>) -> Response {
        let id = self.next_id;
        self.next_id += 1;
        frame::write_frame(&mut self.wr, &ClientMessage { id, request })
            .await
            .unwrap();
        loop {
            match self.next().await {
                ServerMessage::Response { id: got, response } if got == id => return response,
                ServerMessage::Response { .. } => {}
                ServerMessage::Event(event) => events.push(event),
            }
        }
    }

    async fn next(&mut self) -> ServerMessage {
        tokio::time::timeout(TIMEOUT, frame::read_frame(&mut self.rd))
            .await
            .expect("timeout esperando al daemon")
            .unwrap()
            .expect("el daemon cerró la conexión")
    }

    /// Lee eventos hasta que la sesión termine; devuelve toda la salida como texto.
    async fn read_until_exit(&mut self, mut events: Vec<Event>) -> String {
        let mut output = Vec::new();
        loop {
            for event in events.drain(..) {
                match event {
                    Event::Snapshot { bytes, .. } => output = bytes,
                    Event::Output { bytes, .. } => output.extend(bytes),
                    Event::Exited { .. } => return String::from_utf8_lossy(&output).into_owned(),
                    Event::AgentState { .. }
                    | Event::NotesChanged { .. }
                    | Event::BrowserOpened { .. }
                    | Event::BrowserBlocked { .. }
                    | Event::BrowserActivity { .. } => {}
                }
            }
            if let ServerMessage::Event(event) = self.next().await {
                events.push(event);
            }
        }
    }
}

struct DaemonProcess(Child);

impl Drop for DaemonProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
    }
}

fn echo_command() -> Vec<String> {
    if cfg!(windows) {
        vec!["cmd.exe".into(), "/c".into(), "echo hola-lenz".into()]
    } else {
        vec!["/bin/sh".into(), "-c".into(), "echo hola-lenz".into()]
    }
}

#[tokio::test]
async fn sessions_survive_client_disconnect() {
    let unique = format!("e2e-{}", std::process::id());
    let data_dir = std::env::temp_dir().join(format!("lenz-{unique}"));
    let endpoint = if cfg!(windows) {
        format!(r"\\.\pipe\lenz-{unique}")
    } else {
        data_dir.join("daemon.sock").to_string_lossy().into_owned()
    };
    // El cliente de este test usa las mismas variables que el daemon.
    std::env::set_var(paths::DATA_DIR_ENV, &data_dir);
    std::env::set_var(paths::ENDPOINT_ENV, &endpoint);

    let _daemon = DaemonProcess(
        Command::new(env!("CARGO_BIN_EXE_lenz-daemon"))
            .args(["--build-id", "e2e"])
            // Los hooks de Claude Code se instalan en una carpeta de prueba, no en la del usuario.
            .env("CLAUDE_CONFIG_DIR", data_dir.join("claude"))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("no se pudo lanzar lenz-daemon"),
    );

    let mut events = Vec::new();
    let mut client = Client::connect().await;

    let hello = client
        .call(
            Request::Hello {
                protocol_version: lenz_protocol::PROTOCOL_VERSION,
            },
            &mut events,
        )
        .await;
    assert!(
        matches!(hello, Response::Hello { ref build_id, .. } if build_id == "e2e"),
        "{hello:?}"
    );

    let created = client
        .call(
            Request::CreateSession {
                cwd: None,
                command: Some(echo_command()),
                env: vec![("LENZ_E2E".into(), "1".into())],
                title: None,
                cols: 80,
                rows: 24,
            },
            &mut events,
        )
        .await;
    let Response::Session(SessionInfo { id, .. }) = created else {
        panic!("se esperaba Session, llegó {created:?}");
    };

    let subscribed = client
        .call(
            Request::Subscribe {
                session: id.clone(),
            },
            &mut events,
        )
        .await;
    assert_eq!(subscribed, Response::Ok);
    let output = client.read_until_exit(events).await;
    assert!(
        output.contains("hola-lenz"),
        "salida inesperada: {output:?}"
    );

    // Desconectar y volver: la sesión sigue en el daemon con su scrollback.
    drop(client);
    let mut events = Vec::new();
    let mut client = Client::connect().await;
    let Response::Sessions(sessions) = client.call(Request::ListSessions, &mut events).await else {
        panic!("se esperaba Sessions");
    };
    let session = sessions
        .iter()
        .find(|s| s.id == id)
        .expect("la sesión desapareció");
    assert!(session.exited);

    client
        .call(
            Request::Subscribe {
                session: id.clone(),
            },
            &mut events,
        )
        .await;
    let replay = client.read_until_exit(events).await;
    assert!(
        replay.contains("hola-lenz"),
        "el snapshot no conservó la salida: {replay:?}"
    );

    // Un hook del agente (el mismo binario con `--hook`) cambia el estado y llega como evento.
    let mut events = Vec::new();
    // Claude Code le pasa el JSON del evento por stdin, con su `session_id` (la conversación).
    let mut hook = Command::new(env!("CARGO_BIN_EXE_lenz-daemon"))
        .args(["--hook", "working"])
        .env("LENZ_SESSION_ID", &id.0)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("no se pudo correr el hook");
    {
        use std::io::Write;
        let mut stdin = hook.stdin.take().unwrap();
        stdin.write_all(br#"{"session_id":"conv-1"}"#).unwrap();
    }
    assert!(hook.wait().unwrap().success());
    let state = loop {
        if let Some(Event::AgentState {
            session,
            state,
            agent,
            conversation,
            ..
        }) = events.pop()
        {
            assert_eq!(session, id);
            assert_eq!(agent.as_deref(), Some("claude"));
            assert_eq!(conversation.as_deref(), Some("conv-1"));
            break state;
        }
        if let ServerMessage::Event(event) = client.next().await {
            events.push(event);
        }
    };
    assert_eq!(state, Some(lenz_protocol::AgentState::Working));
    let installed = std::fs::read_to_string(data_dir.join("claude").join("settings.json"))
        .expect("el daemon no instaló los hooks");
    assert!(installed.contains("--hook done"), "{installed}");
    let Response::Sessions(sessions) = client.call(Request::ListSessions, &mut events).await else {
        panic!("se esperaba Sessions");
    };
    let listed = sessions.iter().find(|s| s.id == id).unwrap();
    assert_eq!(listed.agent_state, Some(lenz_protocol::AgentState::Working));
    assert_eq!(listed.conversation.as_deref(), Some("conv-1"));

    // `lenz plan` (el mismo binario con `--plan`) arma el plan de la sesión (ADR 0012).
    let plan = |args: &[&str]| {
        let out = Command::new(env!("CARGO_BIN_EXE_lenz-daemon"))
            .arg("--plan")
            .args(args)
            .env("LENZ_SESSION_ID", &id.0)
            .env_remove("LENZ_HOOK_ENDPOINT")
            .output()
            .expect("no se pudo correr lenz plan");
        assert!(out.status.success(), "{out:?}");
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    assert_eq!(
        plan(&["plan", "set", "Leer", "Probar"]),
        "1 [ ] Leer\n2 [ ] Probar"
    );
    assert_eq!(plan(&["done", "1"]), "1 [x] Leer\n2 [ ] Probar");
    let Response::Sessions(sessions) = client.call(Request::ListSessions, &mut events).await else {
        panic!("se esperaba Sessions");
    };
    let listed = sessions.iter().find(|s| s.id == id).unwrap();
    assert_eq!(listed.plan.len(), 2);
    assert_eq!(listed.plan[0].status, lenz_protocol::PlanStatus::Completed);

    // El lienzo se guarda en SQLite y vuelve igual.
    let mut events = Vec::new();
    assert_eq!(
        client
            .call(
                Request::LoadCanvas {
                    canvas: "p-1".into()
                },
                &mut events
            )
            .await,
        Response::Canvas { document: None }
    );
    let document = r#"{"version":1,"nodes":[]}"#.to_string();
    assert_eq!(
        client
            .call(
                Request::SaveCanvas {
                    canvas: "p-1".into(),
                    document: document.clone()
                },
                &mut events
            )
            .await,
        Response::Ok
    );
    assert_eq!(
        client
            .call(
                Request::LoadCanvas {
                    canvas: "p-1".into()
                },
                &mut events
            )
            .await,
        Response::Canvas {
            document: Some(document)
        }
    );

    // La vista Terminal de un proyecto se guarda aparte del lienzo.
    let workspace = r#"{"version":1,"groups":{}}"#.to_string();
    assert_eq!(
        client
            .call(
                Request::SaveWorkspace {
                    workspace: "p-1".into(),
                    document: workspace.clone()
                },
                &mut events
            )
            .await,
        Response::Ok
    );
    assert_eq!(
        client
            .call(
                Request::LoadWorkspace {
                    workspace: "p-1".into()
                },
                &mut events
            )
            .await,
        Response::Workspace {
            document: Some(workspace)
        }
    );

    // La imagen de fondo del lienzo se guarda, vuelve igual y se puede quitar.
    assert_eq!(
        client
            .call(Request::LoadCanvasBackground, &mut events)
            .await,
        Response::CanvasBackground { bytes: None }
    );
    let image = b"\x89PNG\r\n\x1a\nlenz".to_vec();
    assert_eq!(
        client
            .call(
                Request::SaveCanvasBackground {
                    bytes: Some(image.clone())
                },
                &mut events
            )
            .await,
        Response::Ok
    );
    assert_eq!(
        client
            .call(Request::LoadCanvasBackground, &mut events)
            .await,
        Response::CanvasBackground { bytes: Some(image) }
    );
    assert_eq!(
        client
            .call(Request::SaveCanvasBackground { bytes: None }, &mut events)
            .await,
        Response::Ok
    );
    assert_eq!(
        client
            .call(Request::LoadCanvasBackground, &mut events)
            .await,
        Response::CanvasBackground { bytes: None }
    );

    assert_eq!(
        client
            .call(Request::CloseSession { session: id }, &mut events)
            .await,
        Response::Ok
    );
    assert_eq!(
        client.call(Request::Shutdown, &mut events).await,
        Response::Ok
    );
    let _ = std::fs::remove_dir_all(&data_dir);
}
