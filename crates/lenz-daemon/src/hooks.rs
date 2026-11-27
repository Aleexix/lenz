//! Estado de los agentes por hooks (trabajando, espera al usuario, terminó).
//!
//! Al arrancar, el daemon registra en `~/.claude/settings.json` hooks que ejecutan este mismo
//! binario (`lenz-daemon --hook <evento>`), sin tocar los demás hooks del usuario y con copia de
//! respaldo. Así funcionan también con un `claude` escrito a mano en una terminal de Lenz.
//! Fuera de Lenz no hacen nada: sin `LENZ_SESSION_ID` (lo pone el daemon en cada sesión) el hook
//! sale al instante. Dentro, le avisa al daemon de esa sesión (`LENZ_HOOK_ENDPOINT`) con
//! [`Request::SetAgentState`]. Ver `docs/adr/0004-estado-de-agentes-por-hooks.md`.

use std::{io::Read, path::Path, time::Duration};

use lenz_protocol::{
    frame, paths, transport, AgentState, ClientMessage, Request, ServerMessage, SessionId,
};
use serde_json::{json, Map, Value};

use crate::claude_limits;

const FLAG: &str = "--hook";
/// Variable con el pipe/socket del daemon dueño de la sesión: el hook de un daemon de desarrollo
/// y el de uno instalado se encuentran aunque el registrado en Claude Code sea el otro binario.
pub const ENDPOINT_ENV: &str = "LENZ_HOOK_ENDPOINT";
/// Si el daemon no contesta en este tiempo, el hook se rinde: nunca debe frenar al agente.
const TIMEOUT: Duration = Duration::from_secs(2);

/// Qué hace cada evento de Claude Code. `notification` decide según el tipo de aviso.
const EVENTS: &[(&str, &str)] = &[
    ("SessionStart", "start"),
    ("UserPromptSubmit", "working"),
    ("PostToolUse", "working"),
    ("Notification", "notification"),
    ("Stop", "done"),
    ("SessionEnd", "end"),
];

/// Registra (o actualiza) los hooks de Lenz en la configuración de Claude Code. Solo escribe si
/// algo cambió. Los errores se registran en el log: sin hooks, las terminales funcionan igual.
pub fn install() {
    if let Err(e) = try_install() {
        tracing::warn!(error = %format!("{e:#}"), "no se pudieron instalar los hooks de Claude Code");
    }
}

fn try_install() -> anyhow::Result<()> {
    use anyhow::Context;
    let path = claude_limits::settings_path().context("sin carpeta de Claude Code")?;
    let mut settings = claude_limits::read_settings()?;
    let before = settings.clone();
    let exe = std::env::current_exe()?;
    // Barras `/` también en Windows: Claude Code corre los hooks con bash, y así sirve igual.
    merge_hooks(&mut settings, &exe.to_string_lossy().replace('\\', "/"))?;
    if settings == before {
        return Ok(());
    }
    if path.exists() {
        std::fs::copy(&path, path.with_extension("json.lenz-backup"))
            .with_context(|| format!("no se pudo respaldar {}", path.display()))?;
    }
    let text = serde_json::to_string_pretty(&settings)? + "\n";
    claude_limits::write_atomic(&path, text.as_bytes())?;
    tracing::info!(path = %path.display(), "hooks de Claude Code instalados");
    Ok(())
}

/// Un comando nuestro (de este u otro binario de Lenz, p. ej. el de desarrollo).
fn is_ours(command: &Value) -> bool {
    command
        .get("command")
        .and_then(Value::as_str)
        .is_some_and(|c| c.contains("lenz-daemon") && c.contains(FLAG))
}

/// Quita los hooks de Lenz que hubiera y agrega los de `exe`, sin tocar los del usuario.
fn merge_hooks(settings: &mut Value, exe: &str) -> anyhow::Result<()> {
    let obj = settings
        .as_object_mut()
        .ok_or_else(|| anyhow::anyhow!("settings.json no es un objeto JSON"))?;
    let hooks = obj
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()))
        .as_object_mut()
        .ok_or_else(|| anyhow::anyhow!("\"hooks\" no es un objeto"))?;
    for (event, kind) in EVENTS {
        let groups = hooks
            .entry(*event)
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or_else(|| anyhow::anyhow!("hooks.{event} no es una lista"))?;
        groups.retain(|group| {
            !group
                .get("hooks")
                .and_then(Value::as_array)
                .is_some_and(|list| list.iter().any(is_ours))
        });
        let command = json!({
            "type": "command",
            "command": format!("\"{exe}\" {FLAG} {kind}"),
            "timeout": 5,
        });
        groups.push(if *event == "PostToolUse" {
            json!({ "matcher": "*", "hooks": [command] })
        } else {
            json!({ "hooks": [command] })
        });
    }
    Ok(())
}

/// `lenz-daemon --hook <evento>`: lo ejecuta Claude Code. Nunca falla ni imprime nada (lo que
/// escriba en stdout podría terminar en el contexto del agente).
pub fn run_hook(args: &[String]) {
    let kind = args
        .iter()
        .position(|a| a == FLAG)
        .and_then(|i| args.get(i + 1))
        .map(String::as_str)
        .unwrap_or_default();
    let mut input = String::new();
    let _ = std::io::stdin()
        .take(1024 * 1024)
        .read_to_string(&mut input);
    let Some(state) = state_for(kind, &input) else {
        return;
    };
    let Ok(session) = std::env::var("LENZ_SESSION_ID") else {
        return;
    };
    if let Ok(endpoint) = std::env::var(ENDPOINT_ENV) {
        std::env::set_var(paths::ENDPOINT_ENV, endpoint);
    }
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return;
    };
    // El temporizador se crea dentro del runtime (fuera de él, tokio entra en pánico).
    let conversation = conversation_of(&input);
    runtime.block_on(async {
        let request = Request::SetAgentState {
            session: SessionId(session),
            state,
            agent: agent_for(kind),
            conversation,
        };
        let _ = tokio::time::timeout(TIMEOUT, send(request)).await;
    });
}

/// `Some(None)` borra el estado; `None` deja el que había.
fn state_for(kind: &str, input: &str) -> Option<Option<AgentState>> {
    match kind {
        "working" => Some(Some(AgentState::Working)),
        "done" => Some(Some(AgentState::Done)),
        "start" | "end" => Some(None),
        "notification" => {
            let kind = serde_json::from_str::<Value>(input)
                .ok()
                .and_then(|v| v.get("notification_type")?.as_str().map(str::to_owned));
            match kind.as_deref() {
                // "Sigue esperando tu mensaje" (tras un rato sin escribir) o un login: no cambia nada.
                Some("idle_prompt" | "auth_success") => None,
                // Un permiso, una pregunta o una versión vieja que no dice el tipo.
                _ => Some(Some(AgentState::NeedsInput)),
            }
        }
        _ => None,
    }
}

/// `session_id` de Claude Code (la conversación), que llega en el JSON de cada hook.
///
/// Solo cuenta si la conversación ya está guardada (`transcript_path` existe): Claude escribe el
/// archivo con el primer mensaje, y `SessionStart` llega antes. Guardar ese id haría que
/// "Reanudar" pidiera una conversación inexistente ("No conversation found"). Si el hook no trae
/// `transcript_path` (versiones viejas), se acepta el id como antes.
fn conversation_of(input: &str) -> Option<String> {
    conversation_with(input, |path| Path::new(path).is_file())
}

fn conversation_with(input: &str, saved: impl Fn(&str) -> bool) -> Option<String> {
    let value = serde_json::from_str::<Value>(input).ok()?;
    if let Some(transcript) = value.get("transcript_path").and_then(Value::as_str) {
        if !saved(transcript) {
            return None;
        }
    }
    value
        .get("session_id")?
        .as_str()
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
}

/// Qué agente corre en la sesión: Claude Code mientras no haya terminado (`end`). La pestaña
/// muestra su logo aunque se haya escrito `claude` a mano en una shell.
fn agent_for(kind: &str) -> Option<String> {
    (kind != "end").then(|| "claude".to_string())
}

async fn send(request: Request) -> anyhow::Result<()> {
    let stream = transport::connect().await?;
    let (mut rd, mut wr) = tokio::io::split(stream);
    let msg = ClientMessage { id: 1, request };
    frame::write_frame(&mut wr, &msg).await?;
    let _: Option<ServerMessage> = frame::read_frame(&mut rd).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_conversation_id() {
        assert_eq!(
            conversation_of(r#"{"session_id":"abc-123","hook_event_name":"Stop"}"#).as_deref(),
            Some("abc-123")
        );
        assert_eq!(conversation_of(r#"{"session_id":""}"#), None);
        assert_eq!(conversation_of("no es json"), None);
    }

    #[test]
    fn ignores_a_conversation_that_was_never_saved() {
        let input = r#"{"session_id":"abc-123","transcript_path":"C:/x/abc-123.jsonl"}"#;
        assert_eq!(conversation_with(input, |_| false), None);
        assert_eq!(
            conversation_with(input, |p| p == "C:/x/abc-123.jsonl").as_deref(),
            Some("abc-123")
        );
    }

    #[test]
    fn maps_hook_events() {
        assert_eq!(state_for("working", ""), Some(Some(AgentState::Working)));
        assert_eq!(state_for("done", ""), Some(Some(AgentState::Done)));
        assert_eq!(state_for("start", ""), Some(None));
        assert_eq!(state_for("end", ""), Some(None));
        assert_eq!(agent_for("start").as_deref(), Some("claude"));
        assert_eq!(agent_for("end"), None);
        assert_eq!(
            state_for(
                "notification",
                r#"{"notification_type":"permission_prompt"}"#
            ),
            Some(Some(AgentState::NeedsInput))
        );
        assert_eq!(
            state_for("notification", r#"{"notification_type":"idle_prompt"}"#),
            None
        );
        assert_eq!(
            state_for("notification", ""),
            Some(Some(AgentState::NeedsInput))
        );
        assert_eq!(state_for("otro", ""), None);
    }

    #[test]
    fn merges_without_touching_user_hooks() {
        let mut settings = json!({
            "model": "opus",
            "hooks": { "Stop": [
                { "hooks": [{ "type": "command", "command": "say listo" }] },
                { "hooks": [{ "type": "command", "command": "\"C:/old/lenz-daemon.exe\" --hook done" }] }
            ] }
        });
        merge_hooks(&mut settings, "C:/x/lenz-daemon.exe").unwrap();
        let stop = settings["hooks"]["Stop"].as_array().unwrap();
        assert_eq!(stop.len(), 2);
        assert_eq!(stop[0]["hooks"][0]["command"], "say listo");
        assert_eq!(
            stop[1]["hooks"][0]["command"],
            "\"C:/x/lenz-daemon.exe\" --hook done"
        );
        assert_eq!(settings["hooks"]["PostToolUse"][0]["matcher"], "*");
        assert_eq!(settings["model"], "opus");

        // Volver a instalar no duplica.
        let again = settings.clone();
        merge_hooks(&mut settings, "C:/x/lenz-daemon.exe").unwrap();
        assert_eq!(settings, again);
    }
}
