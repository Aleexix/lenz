//! Comandos Tauri invocados desde `apps/desktop/src/lib/ipc.ts`.
//! Cada comando delega al daemon a través de `DaemonClient`; nada de lógica de negocio aquí.

use lenz_protocol::{ClaudeLimits, Request, Response, SessionId, SessionInfo, UsageBucket};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};

use crate::daemon_client::DaemonClient;

type CmdResult<T> = Result<T, String>;

#[tauri::command]
pub fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
pub async fn list_sessions(client: State<'_, DaemonClient>) -> CmdResult<Vec<SessionInfo>> {
    match client.request(Request::ListSessions).await? {
        Response::Sessions(sessions) => Ok(sessions),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn create_session(
    client: State<'_, DaemonClient>,
    cols: u16,
    rows: u16,
) -> CmdResult<SessionInfo> {
    let request = Request::CreateSession {
        cwd: None,
        command: None,
        cols,
        rows,
    };
    match client.request(request).await? {
        Response::Session(info) => Ok(info),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn attach_session(
    client: State<'_, DaemonClient>,
    session_id: String,
    on_event: Channel<InvokeResponseBody>,
) -> CmdResult<u64> {
    client.attach(SessionId(session_id), on_event).await
}

#[tauri::command]
pub async fn detach_session(
    client: State<'_, DaemonClient>,
    session_id: String,
    token: u64,
) -> CmdResult<()> {
    client.detach(SessionId(session_id), token).await
}

#[tauri::command]
pub async fn write_input(
    client: State<'_, DaemonClient>,
    session_id: String,
    data: String,
) -> CmdResult<()> {
    let request = Request::WriteInput {
        session: SessionId(session_id),
        bytes: data.into_bytes(),
    };
    client.request(request).await.map(|_| ())
}

#[tauri::command]
pub async fn resize_session(
    client: State<'_, DaemonClient>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> CmdResult<()> {
    let request = Request::Resize {
        session: SessionId(session_id),
        cols,
        rows,
    };
    client.request(request).await.map(|_| ())
}

#[tauri::command]
pub async fn close_session(client: State<'_, DaemonClient>, session_id: String) -> CmdResult<()> {
    let request = Request::CloseSession {
        session: SessionId(session_id),
    };
    client.request(request).await.map(|_| ())
}

/// Último lienzo guardado en el daemon (JSON), o `None` si no hay.
#[tauri::command]
pub async fn load_canvas(client: State<'_, DaemonClient>) -> CmdResult<Option<String>> {
    match client.request(Request::LoadCanvas).await? {
        Response::Canvas { document } => Ok(document),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn save_canvas(client: State<'_, DaemonClient>, document: String) -> CmdResult<()> {
    let request = Request::SaveCanvas { document };
    match client.request(request).await? {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Uso de tokens de los agentes desde `since_ms` (de sus registros locales, vía daemon).
#[tauri::command]
pub async fn agent_usage(
    client: State<'_, DaemonClient>,
    since_ms: i64,
) -> CmdResult<Vec<UsageBucket>> {
    match client.request(Request::AgentUsage { since_ms }).await? {
        Response::AgentUsage(buckets) => Ok(buckets),
        other => Err(unexpected(other)),
    }
}

/// Límites del plan de Claude (% de 5 horas y semanal) que informó Claude Code.
#[tauri::command]
pub async fn claude_limits(client: State<'_, DaemonClient>) -> CmdResult<ClaudeLimits> {
    match client.request(Request::ClaudeLimits).await? {
        Response::ClaudeLimits(limits) => Ok(limits),
        other => Err(unexpected(other)),
    }
}

/// Registra o quita la línea de estado de Lenz en Claude Code (solo con el clic del usuario).
#[tauri::command]
pub async fn set_claude_statusline(
    client: State<'_, DaemonClient>,
    enabled: bool,
) -> CmdResult<ClaudeLimits> {
    match client
        .request(Request::SetClaudeStatusline { enabled })
        .await?
    {
        Response::ClaudeLimits(limits) => Ok(limits),
        other => Err(unexpected(other)),
    }
}

fn unexpected(response: Response) -> String {
    format!("respuesta inesperada del daemon: {response:?}")
}
