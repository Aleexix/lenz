//! Servidor IPC: named pipe en Windows y socket Unix en macOS (ver `lenz_protocol::paths::endpoint`).
//! Lee frames de `lenz-protocol`, responde `Request`s y reenvía la salida de las sesiones suscritas.

use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use lenz_protocol::{
    frame, BrowserInfo, ClientMessage, Event, Request, Response, ServerMessage, SessionId,
    SessionInfo, PROTOCOL_VERSION,
};
use tokio::{
    io::{AsyncRead, AsyncWrite},
    sync::{
        broadcast::{
            self,
            error::{RecvError, TryRecvError},
        },
        mpsc, watch,
    },
    task::JoinHandle,
};

use crate::{
    agent_detect::AgentDetector,
    browser::BrowserManager,
    files, notes, resume,
    session::{CreateSpec, Session, SessionManager, SessionOutput},
    storage::Storage,
    usage::UsageReader,
};

/// Sin clientes ni sesiones durante este tiempo, el daemon se apaga solo.
const IDLE_SHUTDOWN: Duration = Duration::from_secs(10 * 60);
/// Tope de bytes por evento `Output` al agrupar salida.
const MAX_BATCH: usize = 256 * 1024;

pub struct Daemon {
    pub sessions: SessionManager,
    /// `None` si no se pudo abrir la base de datos: las terminales siguen funcionando.
    storage: Option<Storage>,
    usage: UsageReader,
    build_id: String,
    clients: AtomicUsize,
    idle_since: Mutex<Instant>,
    shutdown: watch::Sender<bool>,
    /// Eventos para todos los clientes (no solo los suscritos a una sesión).
    events: broadcast::Sender<Event>,
    /// Pestañas de la ejecución anterior con una conversación por reanudar (sin proceso).
    dormant: Mutex<Vec<SessionInfo>>,
    /// Ve qué agente corre en cada terminal después de un Enter (ADR 0007).
    agents: AgentDetector,
    /// La bóveda de notas que se está vigilando (una sola para todo Lenz; ADR 0009).
    notes: Mutex<Option<notes::Watcher>>,
    /// Navegadores del agente abiertos (ADR 0015).
    browsers: BrowserManager,
}

impl Daemon {
    pub fn new(build_id: String) -> Arc<Self> {
        let db = lenz_protocol::paths::database();
        let storage = Storage::open(&db)
            .inspect_err(|e| tracing::error!(error = %format!("{e:#}"), "sin base de datos"))
            .ok();
        let dormant = storage
            .as_ref()
            .and_then(|s| {
                s.load_resumable()
                    .inspect_err(
                        |e| tracing::warn!(error = %format!("{e:#}"), "pestañas por reanudar"),
                    )
                    .ok()
            })
            .unwrap_or_default();
        let events = broadcast::channel(256).0;
        Arc::new(Self {
            agents: AgentDetector::new(events.clone()),
            sessions: SessionManager::default(),
            dormant: Mutex::new(dormant),
            storage,
            usage: UsageReader::default(),
            build_id,
            clients: AtomicUsize::new(0),
            idle_since: Mutex::new(Instant::now()),
            shutdown: watch::Sender::new(false),
            events,
            notes: Mutex::new(None),
            browsers: BrowserManager::default(),
        })
    }

    fn request_shutdown(&self) {
        self.shutdown.send_replace(true);
    }

    fn client_connected(&self) {
        self.clients.fetch_add(1, Ordering::SeqCst);
    }

    fn client_disconnected(&self) {
        if self.clients.fetch_sub(1, Ordering::SeqCst) == 1 {
            *self.idle_since.lock().unwrap() = Instant::now();
        }
    }
}

pub async fn serve(daemon: Arc<Daemon>) -> anyhow::Result<()> {
    tokio::spawn(idle_watchdog(daemon.clone()));
    let result = platform::serve(daemon.clone()).await;
    save_sessions(&daemon);
    daemon.browsers.stop_all();
    result
}

async fn idle_watchdog(daemon: Arc<Daemon>) {
    let mut tick = tokio::time::interval(Duration::from_secs(30));
    loop {
        tick.tick().await;
        let idle = daemon.clients.load(Ordering::SeqCst) == 0
            && daemon.sessions.is_empty()
            && daemon.idle_since.lock().unwrap().elapsed() >= IDLE_SHUTDOWN;
        if idle {
            tracing::info!("sin clientes ni sesiones: apagando por inactividad");
            daemon.request_shutdown();
            return;
        }
    }
}

#[cfg(windows)]
mod platform {
    use std::sync::Arc;

    use anyhow::Context;
    use tokio::net::windows::named_pipe::ServerOptions;

    use super::{handle_client, Daemon};

    pub async fn serve(daemon: Arc<Daemon>) -> anyhow::Result<()> {
        let name = lenz_protocol::paths::endpoint();
        let mut server = ServerOptions::new()
            .first_pipe_instance(true)
            .create(&name)
            .with_context(|| format!("no se pudo crear {name} (¿ya hay un daemon corriendo?)"))?;
        let mut shutdown = daemon.shutdown.subscribe();
        tracing::info!(%name, "escuchando");

        loop {
            tokio::select! {
                res = server.connect() => {
                    res?;
                    let next = ServerOptions::new().create(&name)?;
                    let client = std::mem::replace(&mut server, next);
                    tokio::spawn(handle_client(daemon.clone(), client));
                }
                _ = shutdown.changed() => return Ok(()),
            }
        }
    }
}

#[cfg(unix)]
mod platform {
    use std::{os::unix::fs::PermissionsExt, path::PathBuf, sync::Arc};

    use tokio::net::{UnixListener, UnixStream};

    use super::{handle_client, Daemon};

    pub async fn serve(daemon: Arc<Daemon>) -> anyhow::Result<()> {
        let path = PathBuf::from(lenz_protocol::paths::endpoint());
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        if path.exists() {
            if UnixStream::connect(&path).await.is_ok() {
                anyhow::bail!("ya hay un daemon corriendo en {}", path.display());
            }
            std::fs::remove_file(&path)?;
        }
        let listener = UnixListener::bind(&path)?;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
        let mut shutdown = daemon.shutdown.subscribe();
        tracing::info!(path = %path.display(), "escuchando");

        let result = loop {
            tokio::select! {
                res = listener.accept() => match res {
                    Ok((stream, _)) => { tokio::spawn(handle_client(daemon.clone(), stream)); }
                    Err(e) => break Err(e.into()),
                },
                _ = shutdown.changed() => break Ok(()),
            }
        };
        let _ = std::fs::remove_file(&path);
        result
    }
}

async fn handle_client<S>(daemon: Arc<Daemon>, stream: S)
where
    S: AsyncRead + AsyncWrite + Send + 'static,
{
    let (mut rd, mut wr) = tokio::io::split(stream);
    let (out_tx, mut out_rx) = mpsc::channel::<ServerMessage>(256);
    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if let Err(e) = frame::write_frame(&mut wr, &msg).await {
                tracing::debug!(error = %e, "no se pudo escribir al cliente");
                break;
            }
        }
    });

    // Eventos globales (estado de los agentes) hacia este cliente.
    let global = {
        let mut rx = daemon.events.subscribe();
        let out = out_tx.clone();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(event) => {
                        if send(&out, event).await.is_err() {
                            return;
                        }
                    }
                    Err(RecvError::Lagged(_)) => continue,
                    Err(RecvError::Closed) => return,
                }
            }
        })
    };

    daemon.client_connected();
    tracing::debug!("cliente conectado");
    let mut subs: HashMap<SessionId, JoinHandle<()>> = HashMap::new();

    loop {
        let msg: ClientMessage = match frame::read_frame(&mut rd).await {
            Ok(Some(msg)) => msg,
            Ok(None) => break,
            Err(e) => {
                tracing::warn!(error = %e, "frame inválido; cerrando conexión");
                break;
            }
        };
        // Los tickets de DPA van por la red (hasta un minuto): se atienden en su propia tarea.
        if let Request::DpaTickets { token } = &msg.request {
            let out = out_tx.clone();
            let id = msg.id;
            let token = token.clone();
            tokio::spawn(async move {
                let response = Response::DpaTickets(crate::dpa::fetch(&token).await);
                let _ = out.send(ServerMessage::Response { id, response }).await;
            });
            continue;
        }
        // Abrir un navegador espera a que abra su puerto (hasta unos segundos): en otro hilo.
        if matches!(
            msg.request,
            Request::StartBrowser { .. }
                | Request::SessionBrowser { .. }
                | Request::SetBrowserControl { .. }
                | Request::BrowserActivity { .. }
                | Request::OpenUrl { .. }
                | Request::StopBrowser { .. }
        ) {
            let out = out_tx.clone();
            let id = msg.id;
            let request = msg.request;
            let daemon = daemon.clone();
            tokio::task::spawn_blocking(move || {
                let response = browser_request(&daemon, request);
                let _ = out.blocking_send(ServerMessage::Response { id, response });
            });
            continue;
        }
        // Leer o guardar archivos puede tardar (un disco lento, una imagen grande): se hace en
        // otro hilo para que la entrada de las terminales de este cliente no espere detrás.
        if is_file_request(&msg.request) {
            let out = out_tx.clone();
            let id = msg.id;
            let request = msg.request;
            tokio::task::spawn_blocking(move || {
                let response = file_request(request);
                let _ = out.blocking_send(ServerMessage::Response { id, response });
            });
            continue;
        }
        let is_shutdown = matches!(msg.request, Request::Shutdown);
        let response = handle_request(&daemon, msg.request, &out_tx, &mut subs);
        if out_tx
            .send(ServerMessage::Response {
                id: msg.id,
                response,
            })
            .await
            .is_err()
        {
            break;
        }
        if is_shutdown {
            tracing::info!("apagado solicitado por un cliente");
            tokio::time::sleep(Duration::from_millis(100)).await;
            daemon.request_shutdown();
            break;
        }
    }

    for (_, task) in subs.drain() {
        task.abort();
    }
    global.abort();
    writer.abort();
    daemon.client_disconnected();
    tracing::debug!("cliente desconectado");
}

fn handle_request(
    daemon: &Daemon,
    request: Request,
    out: &mpsc::Sender<ServerMessage>,
    subs: &mut HashMap<SessionId, JoinHandle<()>>,
) -> Response {
    match request {
        Request::Hello { protocol_version } => {
            if protocol_version != PROTOCOL_VERSION {
                tracing::warn!(
                    client = protocol_version,
                    daemon = PROTOCOL_VERSION,
                    "protocolo distinto"
                );
            }
            Response::Hello {
                protocol_version: PROTOCOL_VERSION,
                daemon_version: env!("CARGO_PKG_VERSION").into(),
                build_id: daemon.build_id.clone(),
            }
        }
        Request::ListSessions => {
            // Primero las dormidas: eran de antes.
            let mut sessions = daemon.dormant.lock().unwrap().clone();
            sessions.extend(daemon.sessions.list().iter().map(|s| s.info()));
            Response::Sessions(sessions)
        }
        Request::CreateSession {
            cwd,
            command,
            env,
            title,
            cols,
            rows,
        } => {
            // `claude --resume`: con la cuenta que tiene la conversación; si ninguna la tiene
            // (nunca se guardó), abre Claude de cero.
            let (command, env) = resume::prepare(command, env);
            // Todo Claude de Lenz lleva el MCP del navegador, dormido hasta que lo use (ADR 0015).
            let command = command.map(with_browser_mcp);
            match daemon.sessions.create(CreateSpec {
                cwd,
                command,
                env,
                title,
                cols,
                rows,
            }) {
                Ok(session) => {
                    let info = session.info();
                    // Toda terminal vuelve dormida si el daemon se reinicia (ADR 0008).
                    remember_resumable(daemon, &info);
                    Response::Session(info)
                }
                Err(e) => error(e),
            }
        }
        Request::WriteInput { session, bytes } => {
            let response = with_session(daemon, &session, |s| s.write(&bytes));
            // Con Enter puede haber arrancado un agente: el logo de la pestaña no espera al hook.
            if bytes.iter().any(|b| matches!(b, b'\r' | b'\n')) {
                if let Some(s) = daemon.sessions.get(&session) {
                    daemon.agents.check(s);
                }
            }
            response
        }
        Request::Resize {
            session,
            cols,
            rows,
        } => with_session(daemon, &session, |s| s.resize(cols, rows)),
        Request::Subscribe { session: id } => match daemon.sessions.get(&id) {
            Some(session) => {
                if let Some(old) = subs.insert(id, spawn_forwarder(session, out.clone())) {
                    old.abort();
                }
                Response::Ok
            }
            // Una dormida no tiene proceso: se manda la última pantalla que se guardó de ella.
            None => match dormant_screen(daemon, &id) {
                Some(bytes) => {
                    let snapshot = Event::Snapshot {
                        session: id,
                        cols: 0,
                        rows: 0,
                        bytes,
                    };
                    let _ = out.try_send(ServerMessage::Event(snapshot));
                    Response::Ok
                }
                None => not_found(&id),
            },
        },
        Request::Unsubscribe { session } => {
            if let Some(task) = subs.remove(&session) {
                task.abort();
            }
            Response::Ok
        }
        Request::RenameSession { session, title } => match daemon.sessions.get(&session) {
            Some(s) => match s.rename(&title) {
                Ok(()) => {
                    let info = s.info();
                    remember_resumable(daemon, &info);
                    Response::Session(info)
                }
                Err(e) => error(e),
            },
            None => not_found(&session),
        },
        Request::SetAgentState {
            session,
            state,
            agent,
            conversation,
            plan,
            tool,
        } => match daemon.sessions.get(&session) {
            Some(s) => {
                let changed = s.set_agent_state(state, agent.clone(), conversation);
                let plan_changed = plan.is_some_and(|change| s.apply_plan(change));
                let tool_changed = s.set_tool(state, tool);
                if changed || plan_changed || tool_changed {
                    let info = s.info();
                    tracing::debug!(%session, ?state, ?agent, plan_changed, "estado del agente");
                    if changed {
                        remember_resumable(daemon, &info);
                    }
                    let _ = daemon.events.send(Event::AgentState {
                        session,
                        state,
                        agent,
                        conversation: info.conversation,
                        plan: plan_changed.then_some(info.plan),
                        tool: info.tool,
                    });
                }
                Response::Ok
            }
            None => not_found(&session),
        },
        Request::UpdatePlan { session, change } => match daemon.sessions.get(&session) {
            Some(s) => {
                if s.apply_plan(change) {
                    let info = s.info();
                    tracing::debug!(%session, "plan del agente (lenz plan)");
                    let _ = daemon.events.send(Event::AgentState {
                        session,
                        state: info.agent_state,
                        agent: info.agent,
                        conversation: info.conversation,
                        plan: Some(info.plan),
                        tool: info.tool,
                    });
                }
                Response::Ok
            }
            None => not_found(&session),
        },
        Request::CloseSession { session } => {
            if let Some(task) = subs.remove(&session) {
                task.abort();
            }
            if let Some(storage) = &daemon.storage {
                if let Err(e) = storage.delete_resumable(&session) {
                    tracing::warn!(error = %format!("{e:#}"), "no se pudo olvidar la pestaña");
                }
            }
            let dormant = {
                let mut dormant = daemon.dormant.lock().unwrap();
                let before = dormant.len();
                dormant.retain(|s| s.id != session);
                dormant.len() != before
            };
            if daemon.sessions.close(&session) || dormant {
                Response::Ok
            } else {
                not_found(&session)
            }
        }
        Request::LoadCanvas { canvas } => {
            match storage(daemon).and_then(|s| s.load_canvas(&canvas)) {
                Ok(document) => Response::Canvas { document },
                Err(e) => error(e),
            }
        }
        Request::SaveCanvas { canvas, document } => {
            match storage(daemon).and_then(|s| s.save_canvas(&canvas, &document)) {
                Ok(()) => Response::Ok,
                Err(e) => error(e),
            }
        }
        Request::LoadWorkspace { workspace } => {
            match storage(daemon).and_then(|s| s.load_workspace(&workspace)) {
                Ok(document) => Response::Workspace { document },
                Err(e) => error(e),
            }
        }
        Request::SaveWorkspace {
            workspace,
            document,
        } => match storage(daemon).and_then(|s| s.save_workspace(&workspace, &document)) {
            Ok(()) => Response::Ok,
            Err(e) => error(e),
        },
        Request::LoadCanvasBackground => {
            let path = lenz_protocol::paths::canvas_background();
            match tokio::task::block_in_place(|| crate::canvas_background::load(&path)) {
                Ok(bytes) => Response::CanvasBackground { bytes },
                Err(e) => error(e),
            }
        }
        Request::SaveCanvasBackground { bytes } => {
            let path = lenz_protocol::paths::canvas_background();
            match tokio::task::block_in_place(|| {
                crate::canvas_background::save(&path, bytes.as_deref())
            }) {
                Ok(()) => Response::Ok,
                Err(e) => error(e),
            }
        }
        Request::FindCommands { names } => Response::Commands {
            paths: names
                .iter()
                .map(|name| {
                    crate::pty::find_command(name).map(|p| p.to_string_lossy().into_owned())
                })
                .collect(),
        },
        Request::LoadSettings => match storage(daemon).and_then(Storage::load_settings) {
            Ok(document) => Response::Settings { document },
            Err(e) => error(e),
        },
        Request::SaveSettings { document } => {
            match storage(daemon).and_then(|s| s.save_settings(&document)) {
                Ok(()) => Response::Ok,
                Err(e) => error(e),
            }
        }
        // Lee archivos del disco: se corre fuera del hilo de tokio para no frenar a nadie.
        Request::AgentUsage { since_ms } => {
            Response::AgentUsage(tokio::task::block_in_place(|| {
                daemon.usage.report(since_ms)
            }))
        }
        Request::WatchNotes { vault } => match watch_notes(daemon, vault) {
            Ok(()) => Response::Ok,
            Err(e) => error(e),
        },
        Request::ClaudeLimits => Response::ClaudeLimits(crate::claude_limits::status()),
        Request::SetClaudeStatusline { enabled } => {
            match crate::claude_limits::set_enabled(enabled) {
                Ok(limits) => Response::ClaudeLimits(limits),
                Err(e) => error(e),
            }
        }
        request @ (Request::ListDir { .. }
        | Request::ReadFile { .. }
        | Request::WriteFile { .. }
        | Request::FileModified { .. }
        | Request::GitStatus { .. }
        | Request::GitPanel { .. }
        | Request::GitFileDiff { .. }
        | Request::GitStage { .. }
        | Request::GitCommit { .. }
        | Request::GitPush { .. }
        | Request::SuggestCommitMessage { .. }
        | Request::ReadImage { .. }
        | Request::SavePastedImage { .. }
        | Request::ListNotes { .. }
        | Request::NoteLinks { .. }
        | Request::SearchNotes { .. }
        | Request::CreateEntry { .. }
        | Request::RenameEntry { .. }
        | Request::TrashEntry { .. }
        | Request::ListChats { .. }
        | Request::ReadChat { .. }
        | Request::SearchChats { .. }) => file_request(request),
        // Se atiende antes, en `handle_client`, sin bloquear al resto.
        Request::DpaTickets { .. } => Response::Error {
            message: "DpaTickets se atiende aparte".into(),
        },
        // Se atienden antes, en `handle_client`, en otro hilo.
        Request::StartBrowser { .. }
        | Request::SessionBrowser { .. }
        | Request::SetBrowserControl { .. }
        | Request::BrowserActivity { .. }
        | Request::OpenUrl { .. }
        | Request::StopBrowser { .. } => Response::Error {
            message: "el navegador se atiende aparte".into(),
        },
        Request::SessionTask { session } => {
            let canvases = daemon
                .storage
                .as_ref()
                .map(|s| s.all_canvases().unwrap_or_default())
                .unwrap_or_default();
            let text = canvases
                .iter()
                .find_map(|doc| crate::task_context::render(doc, &session.0))
                .unwrap_or_else(|| "Esta terminal no está en ningún lienzo.".into());
            Response::Text(text)
        }
        Request::Shutdown => Response::Ok,
    }
}

/// Suma `--mcp-config` con el MCP del navegador a un comando de Claude Code que no lo tenga.
fn with_browser_mcp(mut command: Vec<String>) -> Vec<String> {
    // Registrado en las cuentas de Claude (ámbito de usuario): no hace falta sumarlo.
    if crate::browser::user_mcp_registered() || !resume::is_claude(command.first()) {
        return command;
    }
    let has = command
        .windows(2)
        .any(|w| w[0] == "--mcp-config" && w[1].ends_with("lenz-mcp.json"));
    if has {
        return command;
    }
    match crate::browser::lazy_mcp_config() {
        Ok(path) => {
            command.push("--mcp-config".into());
            command.push(path.to_string_lossy().into_owned());
        }
        Err(e) => tracing::warn!(error = %format!("{e:#}"), "sin MCP del navegador"),
    }
    command
}

/// Abrir o cerrar un navegador del agente (`browser.rs`). Bloqueante.
fn browser_request(daemon: &Daemon, request: Request) -> Response {
    let result = match request {
        Request::StartBrowser { id } => daemon.browsers.start(&id).map(Response::Browser),
        Request::SessionBrowser { session, start } => {
            let id = crate::browser::session_browser_id(&session.0);
            // El usuario lo está usando: el agente no lo toca, y se le dice qué hacer.
            if start && daemon.browsers.is_controlled(&id) {
                let _ = daemon.events.send(Event::BrowserBlocked { id });
                return error(anyhow::anyhow!(
                    "El usuario tomó el control del navegador y lo está usando. No lo uses ahora: \
                     espera a que te lo devuelva (o pregúntale si ya terminó) y vuelve a intentarlo."
                ));
            }
            if start {
                daemon.browsers.start_fresh(&id).map(|(info, fresh)| {
                    // La app pone el nodo junto a la terminal de la sesión.
                    if fresh {
                        let _ = daemon.events.send(Event::BrowserOpened {
                            id: id.clone(),
                            session,
                        });
                    }
                    Response::Browser(info)
                })
            } else {
                daemon.browsers.reserve(&id).map(|port| {
                    Response::Browser(BrowserInfo {
                        id,
                        port,
                        ws_url: String::new(),
                        mcp_config: String::new(),
                        browser: String::new(),
                    })
                })
            }
        }
        Request::BrowserActivity {
            session,
            tool,
            target,
            text,
        } => {
            let _ = daemon.events.send(Event::BrowserActivity {
                id: crate::browser::session_browser_id(&session.0),
                tool,
                target,
                text,
            });
            Ok(Response::Ok)
        }
        Request::OpenUrl { url } => crate::browser::open_external(&url).map(|()| Response::Ok),
        Request::SetBrowserControl { id, control } => {
            daemon.browsers.set_control(&id, control);
            Ok(Response::Ok)
        }
        Request::StopBrowser { id, forget } => {
            daemon.browsers.stop(&id, forget).map(|()| Response::Ok)
        }
        other => Err(anyhow::anyhow!(
            "no es una petición del navegador: {other:?}"
        )),
    };
    result.unwrap_or_else(error)
}

fn is_file_request(request: &Request) -> bool {
    matches!(
        request,
        Request::ListDir { .. }
            | Request::ReadFile { .. }
            | Request::WriteFile { .. }
            | Request::FileModified { .. }
            | Request::GitStatus { .. }
            | Request::GitPanel { .. }
            | Request::GitFileDiff { .. }
            | Request::GitStage { .. }
            | Request::GitCommit { .. }
            | Request::GitPush { .. }
            | Request::SuggestCommitMessage { .. }
            | Request::ReadImage { .. }
            | Request::SavePastedImage { .. }
            | Request::ListNotes { .. }
            | Request::NoteLinks { .. }
            | Request::SearchNotes { .. }
            | Request::CreateEntry { .. }
            | Request::RenameEntry { .. }
            | Request::TrashEntry { .. }
            | Request::ListChats { .. }
            | Request::ReadChat { .. }
            | Request::SearchChats { .. }
    )
}

/// Explorador, editor, notas, git e imágenes pegadas (`files.rs`, `notes.rs`, `git.rs`, `paste.rs`). Bloqueante: se llama desde `spawn_blocking`.
fn file_request(request: Request) -> Response {
    let result = match request {
        Request::ListDir { path } => files::list_dir(&path).map(Response::DirEntries),
        Request::ReadFile { path } => files::read_file(&path).map(Response::File),
        Request::WriteFile {
            path,
            text,
            expected_modified,
        } => match files::write_file(&path, &text, expected_modified) {
            Ok(modified) => Ok(Response::Modified(Some(modified))),
            Err(e) if e.is::<files::ChangedOnDisk>() => Ok(Response::FileChanged),
            Err(e) => Err(e),
        },
        Request::FileModified { path } => files::modified(&path).map(Response::Modified),
        Request::GitStatus { path } => crate::git::status(&path).map(Response::GitStatus),
        Request::GitPanel { path } => crate::git::panel(&path).map(Response::GitPanel),
        Request::GitFileDiff { path } => crate::git::file_diff(&path).map(Response::Text),
        Request::GitStage { root, paths, stage } => {
            crate::git::stage(&root, &paths, stage).map(|()| Response::Ok)
        }
        Request::GitCommit {
            root,
            message,
            push,
        } => crate::git::commit(&root, &message, push).map(|()| Response::Ok),
        Request::GitPush { root } => crate::git::push(&root).map(|()| Response::Ok),
        Request::SuggestCommitMessage { root } => {
            crate::commit_message::suggest(&root).map(Response::Text)
        }
        Request::ReadImage { path } => files::read_image(&path).map(Response::Bytes),
        Request::SavePastedImage { bytes, extension } => {
            crate::paste::save(&bytes, &extension).map(Response::Path)
        }
        Request::ListNotes { vault } => notes::list(&vault).map(Response::Notes),
        Request::NoteLinks { vault, paths } => {
            notes::links(&vault, paths.as_deref()).map(Response::NoteLinks)
        }
        Request::SearchNotes {
            vault,
            query,
            limit,
        } => {
            notes::search(&vault, &query, limit.unwrap_or(100) as usize).map(Response::NoteMatches)
        }
        Request::CreateEntry { path, dir } => {
            files::create_entry(&path, dir).map(|()| Response::Ok)
        }
        Request::RenameEntry { from, to } => files::rename_entry(&from, &to).map(|()| Response::Ok),
        Request::TrashEntry { path } => files::trash_entry(&path).map(|()| Response::Ok),
        Request::ListChats { cwd } => Ok(Response::Chats(crate::chat::list(&cwd))),
        Request::ReadChat {
            conversation,
            from,
            max_entries,
        } => crate::chat::read(&conversation, from, max_entries.clamp(1, 2000) as usize)
            .map(Response::ChatChunk),
        Request::SearchChats { cwd, query } => {
            Ok(Response::ChatHits(crate::chat::search(&cwd, &query)))
        }
        other => Err(anyhow::anyhow!("no es una petición de archivos: {other:?}")),
    };
    result.unwrap_or_else(error)
}

/// Empieza a vigilar la bóveda `vault` (o deja de vigilar, con `None`). Si ya se vigila esa
/// misma, no hace nada: la UI lo pide cada vez que relee el árbol (así se recupera solo si el
/// daemon se reinició).
fn watch_notes(daemon: &Daemon, vault: Option<String>) -> anyhow::Result<()> {
    let mut current = daemon.notes.lock().unwrap();
    if current.as_ref().map(|w| &w.vault) == vault.as_ref() {
        return Ok(());
    }
    *current = None;
    if let Some(vault) = vault {
        let watcher =
            tokio::task::block_in_place(|| notes::Watcher::start(&vault, daemon.events.clone()))?;
        *current = Some(watcher);
    }
    Ok(())
}

/// Pantalla guardada de una pestaña dormida (vacía si no se guardó ninguna); `None` si no es una.
fn dormant_screen(daemon: &Daemon, id: &SessionId) -> Option<Vec<u8>> {
    if !daemon.dormant.lock().unwrap().iter().any(|s| &s.id == id) {
        return None;
    }
    let screen = daemon
        .storage
        .as_ref()
        .and_then(|s| s.load_screen(id).ok().flatten());
    Some(screen.unwrap_or_default())
}

/// Lo que se guarda de la pantalla de cada terminal al apagar el daemon.
const SAVED_SCREEN_BYTES: usize = 256 * 1024;

/// Antes de apagarse: guarda cada terminal y su última pantalla, para que vuelvan dormidas.
pub fn save_sessions(daemon: &Daemon) {
    let Some(storage) = &daemon.storage else {
        return;
    };
    for session in daemon.sessions.list() {
        let info = session.info();
        let saved = storage
            .save_resumable(&info)
            .and_then(|()| storage.save_screen(&info.id, &session.screen_tail(SAVED_SCREEN_BYTES)));
        if let Err(e) = saved {
            tracing::warn!(session = %info.id, error = %format!("{e:#}"), "no se pudo guardar la terminal");
        }
    }
}

/// Guarda la pestaña para que vuelva dormida si el daemon se reinicia.
fn remember_resumable(daemon: &Daemon, info: &SessionInfo) {
    if let Some(storage) = &daemon.storage {
        if let Err(e) = storage.save_resumable(info) {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar la pestaña");
        }
    }
}

fn storage(daemon: &Daemon) -> anyhow::Result<&Storage> {
    daemon
        .storage
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("la base de datos del daemon no está disponible"))
}

fn with_session(
    daemon: &Daemon,
    id: &SessionId,
    f: impl FnOnce(&Session) -> anyhow::Result<()>,
) -> Response {
    match daemon.sessions.get(id) {
        Some(session) => match f(&session) {
            Ok(()) => Response::Ok,
            Err(e) => error(e),
        },
        None => not_found(id),
    }
}

fn error(e: anyhow::Error) -> Response {
    Response::Error {
        message: format!("{e:#}"),
    }
}

fn not_found(id: &SessionId) -> Response {
    Response::Error {
        message: format!("no existe la sesión {id}"),
    }
}

/// Reenvía la salida de una sesión a un cliente: primero el snapshot, luego la salida agrupada.
/// Si el cliente se queda atrás (`Lagged`), vuelve a mandar un snapshot completo.
fn spawn_forwarder(session: Arc<Session>, out: mpsc::Sender<ServerMessage>) -> JoinHandle<()> {
    tokio::spawn(async move {
        let id = session.id.clone();
        'resync: loop {
            let sub = session.subscribe();
            let mut rx = sub.rx;
            let (cols, rows) = sub.size;
            let snapshot = Event::Snapshot {
                session: id.clone(),
                cols,
                rows,
                bytes: sub.snapshot,
            };
            if send(&out, snapshot).await.is_err() {
                return;
            }
            if let Some(code) = sub.exit {
                let _ = send(
                    &out,
                    Event::Exited {
                        session: id.clone(),
                        exit_code: code,
                    },
                )
                .await;
                return;
            }

            loop {
                let first = match rx.recv().await {
                    Ok(output) => output,
                    Err(RecvError::Lagged(_)) => continue 'resync,
                    Err(RecvError::Closed) => return,
                };
                let mut batch = Vec::new();
                let mut exit = None;
                match first {
                    SessionOutput::Data(data) => batch.extend_from_slice(&data),
                    SessionOutput::Exited(code) => exit = Some(code),
                }
                // Agrupa lo que ya esté disponible sin esperar.
                while exit.is_none() && batch.len() < MAX_BATCH {
                    match rx.try_recv() {
                        Ok(SessionOutput::Data(data)) => batch.extend_from_slice(&data),
                        Ok(SessionOutput::Exited(code)) => exit = Some(code),
                        Err(TryRecvError::Lagged(_)) => continue 'resync,
                        Err(_) => break,
                    }
                }
                if !batch.is_empty()
                    && send(
                        &out,
                        Event::Output {
                            session: id.clone(),
                            bytes: batch,
                        },
                    )
                    .await
                    .is_err()
                {
                    return;
                }
                if let Some(code) = exit {
                    let _ = send(
                        &out,
                        Event::Exited {
                            session: id.clone(),
                            exit_code: code,
                        },
                    )
                    .await;
                    return;
                }
            }
        }
    })
}

async fn send(out: &mpsc::Sender<ServerMessage>, event: Event) -> Result<(), ()> {
    out.send(ServerMessage::Event(event)).await.map_err(|_| ())
}
