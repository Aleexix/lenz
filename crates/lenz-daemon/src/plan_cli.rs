//! `lenz plan`: el comando con que un agente arma su plan en una terminal de Lenz (ADR 0012).
//!
//! Las herramientas de lista de pasos de Claude Code (`TaskCreate`…) no están en todas las
//! versiones ni en todas las sesiones, así que Lenz trae su propio comando, que sirve con
//! cualquier agente que pueda ejecutar comandos. El daemon deja en `<datos>/cli` un `lenz`
//! (script de shell, y en Windows también `lenz.cmd`) que llama a la copia fija del daemon con
//! `--plan`, y pone esa carpeta primera en el PATH de cada sesión. Sin instalar ni configurar nada.
//!
//! ```text
//! lenz plan set "Leer" "Cambiar" "Probar"   el plan entero (reemplaza el anterior)
//! lenz plan add "Otro paso"                 un paso más
//! lenz plan start 2 | done 2 | undo 2       en curso, terminado, otra vez pendiente
//! lenz plan remove 2                        lo quita
//! lenz plan                                 muestra el plan
//! ```

use std::{fs, path::PathBuf};

use lenz_protocol::{
    frame, paths, transport, ClientMessage, PlanChange, PlanItem, PlanStatus, Request, Response,
    ServerMessage, SessionId,
};

use crate::{claude_limits, hooks};

pub const FLAG: &str = "--plan";
/// Los pasos de `lenz plan` llevan este prefijo y su número: `lenz:1`, `lenz:2`…
const PREFIX: &str = "lenz:";

/// Carpeta con el comando `lenz`: va primera en el PATH de cada sesión (ver `session.rs`).
pub fn cli_dir() -> PathBuf {
    paths::data_dir().join("cli")
}

/// Deja el comando `lenz` en [`cli_dir`]. Los errores van al log: sin él, todo lo demás anda.
pub fn install() {
    if let Err(e) = try_install() {
        tracing::warn!(error = %format!("{e:#}"), "no se pudo dejar el comando lenz");
    }
}

fn try_install() -> anyhow::Result<()> {
    let exe = claude_limits::stable_exe()?;
    let dir = cli_dir();
    fs::create_dir_all(&dir)?;
    // Barras `/` también en Windows: el script lo corre bash (Git Bash, el de Claude Code).
    let unix_exe = exe.to_string_lossy().replace('\\', "/");
    write_if_changed(
        &dir.join("lenz"),
        &format!("#!/bin/sh\nexec \"{unix_exe}\" {FLAG} \"$@\"\n"),
    )?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir.join("lenz"), fs::Permissions::from_mode(0o755))?;
    }
    if cfg!(windows) {
        // Para cmd y PowerShell, que no ejecutan el script de shell.
        write_if_changed(
            &dir.join("lenz.cmd"),
            &format!("@\"{}\" {FLAG} %*\r\n", exe.display()),
        )?;
    }
    Ok(())
}

fn write_if_changed(path: &std::path::Path, content: &str) -> std::io::Result<()> {
    if fs::read_to_string(path).ok().as_deref() == Some(content) {
        return Ok(());
    }
    fs::write(path, content)
}

/// `lenz-daemon --plan …`: lo ejecuta el agente. Lo que imprime lo lee el agente.
pub fn run(args: &[String]) -> i32 {
    let rest: Vec<&str> = args
        .iter()
        .skip_while(|a| *a != FLAG)
        .skip(1)
        .map(String::as_str)
        .collect();
    // `lenz task`: la tarea conectada a la terminal (título, descripción, checks…).
    let task = matches!(rest.first(), Some(&("task" | "tarea")));
    // `lenz plan set …` y también `lenz set …`.
    let rest = match rest.first() {
        Some(&"plan") => &rest[1..],
        _ => &rest[..],
    };
    let Ok(session) = std::env::var("LENZ_SESSION_ID") else {
        write_err("lenz solo funciona dentro de una terminal de Lenz.");
        return 1;
    };
    if let Ok(endpoint) = std::env::var(hooks::ENDPOINT_ENV) {
        std::env::set_var(paths::ENDPOINT_ENV, endpoint);
    }
    let session = SessionId(session);
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return 1;
    };
    if task {
        return match runtime.block_on(send(Request::SessionTask { session })) {
            Ok(Response::Text(text)) => {
                println_out(&text);
                0
            }
            Ok(_) => 1,
            Err(e) => {
                write_err(&format!("lenz task: {e:#}"));
                1
            }
        };
    }
    match runtime.block_on(execute(&session, rest)) {
        Ok(text) => {
            println_out(&text);
            0
        }
        Err(e) => {
            write_err(&format!("lenz plan: {e:#}"));
            1
        }
    }
}

/// Salida para el agente (no es un log: por eso no va por `tracing`).
fn println_out(text: &str) {
    use std::io::Write;
    let _ = writeln!(std::io::stdout(), "{text}");
}

fn write_err(text: &str) {
    use std::io::Write;
    let _ = writeln!(std::io::stderr(), "{text}");
}

async fn execute(session: &SessionId, args: &[&str]) -> anyhow::Result<String> {
    let current = plan_of(session).await?;
    let change = match parse(args, &current)? {
        Some(change) => change,
        None => return Ok(render(&current)),
    };
    send(Request::UpdatePlan {
        session: session.clone(),
        change,
    })
    .await?;
    Ok(render(&plan_of(session).await?))
}

/// Qué cambio pide el comando (`None`: solo mostrar el plan).
fn parse(args: &[&str], current: &[PlanItem]) -> anyhow::Result<Option<PlanChange>> {
    let texts = |list: &[&str]| -> Vec<String> {
        list.iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect()
    };
    let step = |list: &[&str]| -> anyhow::Result<String> {
        let n: u32 = list
            .first()
            .and_then(|n| n.trim_start_matches('#').parse().ok())
            .ok_or_else(|| anyhow::anyhow!("falta el número del paso (lenz plan para verlos)"))?;
        let id = format!("{PREFIX}{n}");
        anyhow::ensure!(
            current
                .iter()
                .any(|i| i.id == id && i.status != PlanStatus::Deleted),
            "no hay un paso {n} (lenz plan para verlos)"
        );
        Ok(id)
    };
    let status = |list: &[&str], status| -> anyhow::Result<Option<PlanChange>> {
        Ok(Some(PlanChange::Update {
            id: step(list)?,
            status: Some(status),
            text: None,
        }))
    };
    let Some((command, rest)) = args.split_first() else {
        return Ok(None);
    };
    match *command {
        "list" | "show" => Ok(None),
        "set" => {
            let steps = texts(rest);
            anyhow::ensure!(!steps.is_empty(), "lenz plan set \"paso 1\" \"paso 2\" …");
            // Los pasos de antes que no son de `lenz plan` (p. ej. de TaskCreate) se mantienen.
            let mut items: Vec<PlanItem> = current
                .iter()
                .filter(|i| !i.id.starts_with(PREFIX))
                .cloned()
                .collect();
            items.extend(steps.into_iter().enumerate().map(|(i, text)| PlanItem {
                id: format!("{PREFIX}{}", i + 1),
                text,
                status: PlanStatus::Pending,
            }));
            Ok(Some(PlanChange::Replace { items }))
        }
        "add" => {
            let text = texts(rest).join(" ");
            anyhow::ensure!(!text.is_empty(), "lenz plan add \"paso\"");
            Ok(Some(PlanChange::Add {
                id: format!("{PREFIX}{}", next_number(current)),
                text,
            }))
        }
        "start" => status(rest, PlanStatus::InProgress),
        "done" => status(rest, PlanStatus::Completed),
        "undo" => status(rest, PlanStatus::Pending),
        "remove" => status(rest, PlanStatus::Deleted),
        other => anyhow::bail!(
            "no conozco «{other}». Usa: lenz plan set \"paso 1\" \"paso 2\" | add \"paso\" | \
             start N | done N | undo N | remove N"
        ),
    }
}

fn number_of(item: &PlanItem) -> Option<u32> {
    item.id.strip_prefix(PREFIX)?.parse().ok()
}

fn next_number(current: &[PlanItem]) -> u32 {
    current.iter().filter_map(number_of).max().unwrap_or(0) + 1
}

/// El plan como lo ve el agente: `2 [~] Hacer el cambio`.
fn render(plan: &[PlanItem]) -> String {
    let lines: Vec<String> = plan
        .iter()
        .filter(|i| i.status != PlanStatus::Deleted)
        .map(|i| {
            let mark = match i.status {
                PlanStatus::Completed => "[x]",
                PlanStatus::InProgress => "[~]",
                _ => "[ ]",
            };
            match number_of(i) {
                Some(n) => format!("{n} {mark} {}", i.text),
                None => format!("- {mark} {}", i.text),
            }
        })
        .collect();
    if lines.is_empty() {
        "Sin plan todavía. lenz plan set \"paso 1\" \"paso 2\" …".into()
    } else {
        lines.join("\n")
    }
}

async fn plan_of(session: &SessionId) -> anyhow::Result<Vec<PlanItem>> {
    match send(Request::ListSessions).await? {
        Response::Sessions(list) => Ok(list
            .into_iter()
            .find(|s| &s.id == session)
            .map(|s| s.plan)
            .unwrap_or_default()),
        _ => anyhow::bail!("respuesta inesperada del daemon"),
    }
}

pub(crate) async fn send(request: Request) -> anyhow::Result<Response> {
    let stream = tokio::time::timeout(std::time::Duration::from_secs(3), transport::connect())
        .await
        .map_err(|_| anyhow::anyhow!("Lenz no responde"))??;
    let (mut rd, mut wr) = tokio::io::split(stream);
    frame::write_frame(&mut wr, &ClientMessage { id: 1, request }).await?;
    loop {
        match frame::read_frame::<_, ServerMessage>(&mut rd).await? {
            Some(ServerMessage::Response { response, .. }) => match response {
                Response::Error { message } => anyhow::bail!(message),
                response => return Ok(response),
            },
            Some(ServerMessage::Event(_)) => {}
            // Un daemon de antes de `lenz plan` no entiende el pedido y corta.
            None => anyhow::bail!("esta versión de Lenz no tiene lenz plan; actualiza Lenz"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(n: u32, status: PlanStatus) -> PlanItem {
        PlanItem {
            id: format!("{PREFIX}{n}"),
            text: format!("paso {n}"),
            status,
        }
    }

    #[test]
    fn set_numbers_the_steps_and_keeps_the_others() {
        let other = PlanItem {
            id: "c1:1".into(),
            text: "de TaskCreate".into(),
            status: PlanStatus::Pending,
        };
        let Some(PlanChange::Replace { items }) = parse(
            &["set", "Leer", " ", "Probar"],
            std::slice::from_ref(&other),
        )
        .unwrap() else {
            panic!("se esperaba el plan entero");
        };
        assert_eq!(items[0], other);
        assert_eq!(items[1].id, "lenz:1");
        assert_eq!(items[2].id, "lenz:2");
        assert_eq!(items[2].text, "Probar");
    }

    #[test]
    fn marks_steps_by_number() {
        let current = [item(1, PlanStatus::Pending), item(2, PlanStatus::Pending)];
        assert_eq!(
            parse(&["done", "2"], &current).unwrap(),
            Some(PlanChange::Update {
                id: "lenz:2".into(),
                status: Some(PlanStatus::Completed),
                text: None
            })
        );
        assert!(parse(&["done", "7"], &current).is_err());
        assert!(parse(&["done"], &current).is_err());
        assert!(parse(&["bailar"], &current).is_err());
        assert_eq!(parse(&[], &current).unwrap(), None);
        assert_eq!(
            parse(&["add", "Uno", "más"], &current).unwrap(),
            Some(PlanChange::Add {
                id: "lenz:3".into(),
                text: "Uno más".into()
            })
        );
    }

    #[test]
    fn renders_the_plan_for_the_agent() {
        let plan = [
            item(1, PlanStatus::Completed),
            item(2, PlanStatus::InProgress),
            item(3, PlanStatus::Deleted),
        ];
        assert_eq!(render(&plan), "1 [x] paso 1\n2 [~] paso 2");
    }
}
