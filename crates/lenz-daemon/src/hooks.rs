//! Estado de los agentes por hooks (trabajando, espera al usuario, terminó).
//!
//! Al arrancar, el daemon registra en el `settings.json` de cada cuenta de Claude Code
//! (`~/.claude`, `~/.claude-trabajo`…; ver `claude_accounts`) hooks que ejecutan la copia fija
//! del daemon (`lenz-daemon --hook <evento>`), sin tocar los demás hooks del usuario y con copia
//! de respaldo. Así funcionan también con un `claude` escrito a mano en una terminal de Lenz.
//! Fuera de Lenz no hacen nada: sin `LENZ_SESSION_ID` (lo pone el daemon en cada sesión) el hook
//! sale al instante. Dentro, le avisa al daemon de esa sesión (`LENZ_HOOK_ENDPOINT`) con
//! [`Request::SetAgentState`]. Ver `docs/adr/0004-estado-de-agentes-por-hooks.md`.
//!
//! El mismo hook de `PostToolUse` lleva el plan del agente: cuando Claude Code arma o avanza su
//! lista de pasos (`TaskCreate`, `TaskUpdate`, o `TodoWrite` en versiones anteriores) se manda
//! como [`PlanChange`], y la UI lo vuelca en la tarea conectada a la terminal (ADR 0012).

use std::{io::Read, path::Path, time::Duration};

use lenz_protocol::{
    frame, paths, transport, AgentState, AgentTool, ClientMessage, PlanChange, PlanItem,
    PlanStatus, Request, ServerMessage, SessionId,
};
use serde_json::{json, Map, Value};

use crate::{claude_accounts, claude_limits};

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
    ("PreToolUse", "tool"),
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
    let exe = claude_limits::stable_exe()?;
    // Barras `/` también en Windows: Claude Code corre los hooks con bash, y así sirve igual.
    let exe = exe.to_string_lossy().replace('\\', "/");
    for account in claude_accounts::discover() {
        let path = account.settings_path();
        let mut settings = claude_limits::read_settings_at(&path)?;
        let before = settings.clone();
        merge_hooks(&mut settings, &exe)?;
        if settings != before {
            claude_limits::save_settings(&path, &settings)?;
            tracing::info!(path = %path.display(), "hooks de Claude Code instalados");
        }
    }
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
        groups.push(if *event == "PostToolUse" || *event == "PreToolUse" {
            json!({ "matcher": "*", "hooks": [command] })
        } else {
            json!({ "hooks": [command] })
        });
    }
    Ok(())
}

/// Lo que se le dice a Claude Code al empezar en una terminal de Lenz (`SessionStart`): que su
/// lista de pasos se ve como checks en la tarea conectada (ADR 0012). Sin esto, el agente no lo
/// sabe y se pone a buscar cómo hablar con Lenz.
const PLAN_CONTEXT: &str = "Estás en una terminal de Lenz. Cuando un trabajo tenga varios pasos, \
arma el plan con el comando `lenz plan` (ya está en el PATH; ejecútalo con tu herramienta de \
comandos): `lenz plan set \"paso 1\" \"paso 2\" …` crea el plan, `lenz plan start N` al empezar \
un paso, `lenz plan done N` al terminarlo y `lenz plan` lo muestra. Lenz muestra esos pasos como \
checks en la tarea del lienzo conectada a esta terminal. Para saber qué tarea te tocó (título, \
descripción, prioridad, checks y notas de contexto), ejecuta `lenz task`. Para cualquier cosa en \
un navegador (abrir una página, probar una web, iniciar sesión, leer la consola), usa las \
herramientas `mcp__lenz-browser__*`: es el navegador de Lenz, que el usuario ve en vivo junto a \
esta terminal. No abras páginas en el navegador del usuario (ni con comandos como `start`/`open` \
ni con otras extensiones o skills de navegador) salvo que te lo pida así. No busques otra forma \
de hablar con Lenz.";

/// La salida del hook de `SessionStart`: JSON que Claude Code agrega a su contexto.
fn start_output() -> String {
    json!({
        "hookSpecificOutput": {
            "hookEventName": "SessionStart",
            "additionalContext": PLAN_CONTEXT,
        }
    })
    .to_string()
}

/// `lenz-daemon --hook <evento>`: lo ejecuta Claude Code. Nunca falla. Solo imprime en el
/// `SessionStart` de una terminal de Lenz (lo que sale por stdout va al contexto del agente).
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
    if kind == "start" {
        use std::io::Write;
        let _ = std::io::stdout().write_all(start_output().as_bytes());
    }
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
    let plan = (kind == "working").then(|| plan_of(&input)).flatten();
    let tool = (kind == "tool").then(|| tool_of(&input)).flatten();
    runtime.block_on(async {
        let request = Request::SetAgentState {
            session: SessionId(session),
            state,
            agent: agent_for(kind),
            conversation,
            plan,
            tool,
        };
        let _ = tokio::time::timeout(TIMEOUT, send(request)).await;
    });
}

/// Entrada de una herramienta que se guarda como mucho (la UI muestra un resumen).
const MAX_TOOL_INPUT: usize = 4000;

/// La herramienta que va a usar el agente, del JSON de `PreToolUse`.
fn tool_of(input: &str) -> Option<AgentTool> {
    let value = serde_json::from_str::<Value>(input).ok()?;
    let name = value.get("tool_name")?.as_str()?.to_owned();
    let input = value
        .get("tool_input")
        .map(Value::to_string)
        .unwrap_or_default();
    let input = match input.char_indices().nth(MAX_TOOL_INPUT) {
        Some((i, _)) => input[..i].to_owned(),
        None => input,
    };
    Some(AgentTool { name, input })
}

/// `Some(None)` borra el estado; `None` deja el que había.
fn state_for(kind: &str, input: &str) -> Option<Option<AgentState>> {
    match kind {
        "working" | "tool" => Some(Some(AgentState::Working)),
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

/// El cambio del plan que trae un `PostToolUse`, si la herramienta fue de la lista de pasos de
/// Claude Code. Los ids llevan la conversación delante: `"1"` se repite en cada conversación.
fn plan_of(input: &str) -> Option<PlanChange> {
    let value = serde_json::from_str::<Value>(input).ok()?;
    let conversation = value
        .get("session_id")
        .and_then(Value::as_str)
        .unwrap_or("");
    let key = |id: &str| format!("{conversation}:{id}");
    let tool_input = value.get("tool_input")?;
    let text = |v: &Value, field: &str| {
        v.get(field)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
    };
    match value.get("tool_name")?.as_str()? {
        "TaskCreate" => {
            // El id lo pone Claude Code: viene en la respuesta (`{"task":{"id":"1",…}}`).
            let task = value.get("tool_response")?.get("task")?;
            let id = id_of(task.get("id")?)?;
            let text = text(tool_input, "subject").or_else(|| text(task, "subject"))?;
            Some(PlanChange::Add { id: key(&id), text })
        }
        "TaskUpdate" => {
            let id = id_of(tool_input.get("taskId")?)?;
            let status = tool_input
                .get("status")
                .and_then(Value::as_str)
                .and_then(status_of);
            let text = text(tool_input, "subject");
            (status.is_some() || text.is_some()).then(|| PlanChange::Update {
                id: key(&id),
                status,
                text,
            })
        }
        "TodoWrite" => {
            let items = tool_input
                .get("todos")?
                .as_array()?
                .iter()
                .filter_map(|todo| {
                    let text = text(todo, "content")?;
                    let status = todo
                        .get("status")
                        .and_then(Value::as_str)
                        .and_then(status_of)
                        .unwrap_or(PlanStatus::Pending);
                    Some(PlanItem {
                        id: key(&format!("todo:{text}")),
                        text,
                        status,
                    })
                })
                .collect();
            Some(PlanChange::Replace { items })
        }
        _ => None,
    }
}

/// El id de un paso: Claude Code lo manda como texto, pero se acepta también un número.
fn id_of(value: &Value) -> Option<String> {
    match value {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn status_of(status: &str) -> Option<PlanStatus> {
    match status {
        "pending" => Some(PlanStatus::Pending),
        "in_progress" => Some(PlanStatus::InProgress),
        "completed" => Some(PlanStatus::Completed),
        "deleted" => Some(PlanStatus::Deleted),
        _ => None,
    }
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
    fn tells_claude_about_the_plan_at_start() {
        let out: Value = serde_json::from_str(&start_output()).unwrap();
        assert_eq!(out["hookSpecificOutput"]["hookEventName"], "SessionStart");
        let context = out["hookSpecificOutput"]["additionalContext"]
            .as_str()
            .unwrap();
        assert!(context.contains("lenz plan set") && context.contains("lenz plan done"));
        assert!(context.contains("mcp__lenz-browser__") && context.contains("lenz task"));
    }

    #[test]
    fn reads_the_plan_of_claude_code() {
        // Payloads reales de Claude Code 2.1 (capturados con un hook).
        let create = r#"{"session_id":"c1","tool_name":"TaskCreate","tool_input":{"subject":"Paso uno","description":"Paso uno"},"tool_response":{"task":{"id":"1","subject":"Paso uno"}}}"#;
        assert_eq!(
            plan_of(create),
            Some(PlanChange::Add {
                id: "c1:1".into(),
                text: "Paso uno".into()
            })
        );
        let update = r#"{"session_id":"c1","tool_name":"TaskUpdate","tool_input":{"taskId":"1","status":"completed"},"tool_response":{"success":true}}"#;
        assert_eq!(
            plan_of(update),
            Some(PlanChange::Update {
                id: "c1:1".into(),
                status: Some(PlanStatus::Completed),
                text: None
            })
        );
        let todo = r#"{"session_id":"c1","tool_name":"TodoWrite","tool_input":{"todos":[{"content":"Leer","status":"completed"},{"content":"Escribir","status":"in_progress"}]}}"#;
        let Some(PlanChange::Replace { items }) = plan_of(todo) else {
            panic!("se esperaba la lista entera");
        };
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].id, "c1:todo:Leer");
        assert_eq!(items[1].status, PlanStatus::InProgress);
        // Otra herramienta, o un TaskUpdate sin nada que cambiar, no tocan el plan.
        assert_eq!(plan_of(r#"{"tool_name":"Bash","tool_input":{}}"#), None);
        assert_eq!(
            plan_of(r#"{"tool_name":"TaskUpdate","tool_input":{"taskId":"1","owner":"x"}}"#),
            None
        );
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
        assert_eq!(settings["hooks"]["PreToolUse"][0]["matcher"], "*");
        assert_eq!(settings["model"], "opus");

        // Volver a instalar no duplica.
        let again = settings.clone();
        merge_hooks(&mut settings, "C:/x/lenz-daemon.exe").unwrap();
        assert_eq!(settings, again);
    }

    #[test]
    fn reads_the_tool_about_to_run() {
        let input = r#"{"tool_name":"Bash","tool_input":{"command":"npm test"}}"#;
        assert_eq!(
            tool_of(input),
            Some(AgentTool {
                name: "Bash".into(),
                input: r#"{"command":"npm test"}"#.into()
            })
        );
        assert_eq!(state_for("tool", input), Some(Some(AgentState::Working)));
        assert_eq!(tool_of("{}"), None);
    }
}
