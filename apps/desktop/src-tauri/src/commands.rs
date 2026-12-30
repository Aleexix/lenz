//! Comandos Tauri invocados desde `apps/desktop/src/lib/ipc.ts`.
//! Cada comando delega al daemon a través de `DaemonClient`; nada de lógica de negocio aquí.

use lenz_protocol::{
    BrowserInfo, ChatChunk, ChatConversation, ChatHit, ClaudeLimits, DirEntry, DpaFetch,
    FileContent, GitPanel, GitStatus, NoteEntry, NoteLinks, NoteMatch, Request, Response,
    SessionId, SessionInfo, UsageBucket, PROTOCOL_VERSION,
};
use serde::Serialize;
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};

use crate::daemon_client::DaemonClient;

type CmdResult<T> = Result<T, String>;

/// La versión de la app es la de `tauri.conf.json` (la que publica el release y compara el
/// actualizador), no la del crate.
#[tauri::command]
pub fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Datos de la app para Ajustes > Acerca de y el diagnóstico.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    os: &'static str,
    arch: &'static str,
    /// `true` en `pnpm dev` (build de depuración).
    dev: bool,
    protocol_version: u32,
}

#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        dev: cfg!(debug_assertions),
        protocol_version: PROTOCOL_VERSION,
    }
}

/// ¿Corre un daemon viejo que se dejó vivo por tener terminales abiertas?
#[tauri::command]
pub fn daemon_update_pending(client: State<'_, DaemonClient>) -> bool {
    client.update_pending()
}

/// Aplica la versión nueva del daemon ya: las terminales abiertas vuelven dormidas.
#[tauri::command]
pub async fn restart_daemon(client: State<'_, DaemonClient>) -> CmdResult<()> {
    client.restart().await
}

/// Versión del daemon que está corriendo (repite el saludo del handshake).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonInfo {
    version: String,
    protocol_version: u32,
    build_id: String,
}

#[tauri::command]
pub async fn daemon_info(client: State<'_, DaemonClient>) -> CmdResult<DaemonInfo> {
    let request = Request::Hello {
        protocol_version: PROTOCOL_VERSION,
    };
    match client.request(request).await? {
        Response::Hello {
            protocol_version,
            daemon_version,
            build_id,
        } => Ok(DaemonInfo {
            version: daemon_version,
            protocol_version,
            build_id,
        }),
        other => Err(unexpected(other)),
    }
}

/// Abre la carpeta de datos de Lenz (base de datos y `daemon.log`) en el explorador del sistema.
#[tauri::command]
pub fn open_data_folder() -> CmdResult<()> {
    let dir = lenz_protocol::paths::data_dir();
    #[cfg(windows)]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("no se pudo abrir {}: {e}", dir.display()))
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
    cwd: Option<String>,
    command: Option<Vec<String>>,
    env: Option<Vec<(String, String)>>,
    title: Option<String>,
) -> CmdResult<SessionInfo> {
    let request = Request::CreateSession {
        cwd,
        command,
        env: env.unwrap_or_default(),
        title,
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

/// Último lienzo `canvas` guardado en el daemon (JSON), o `None` si no hay.
#[tauri::command]
pub async fn load_canvas(
    client: State<'_, DaemonClient>,
    canvas: String,
) -> CmdResult<Option<String>> {
    match client.request(Request::LoadCanvas { canvas }).await? {
        Response::Canvas { document } => Ok(document),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn save_canvas(
    client: State<'_, DaemonClient>,
    canvas: String,
    document: String,
) -> CmdResult<()> {
    let request = Request::SaveCanvas { canvas, document };
    match client.request(request).await? {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Vista Terminal guardada del proyecto `workspace` (JSON), o `None` si no hay.
#[tauri::command]
pub async fn load_workspace(
    client: State<'_, DaemonClient>,
    workspace: String,
) -> CmdResult<Option<String>> {
    match client.request(Request::LoadWorkspace { workspace }).await? {
        Response::Workspace { document } => Ok(document),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn save_workspace(
    client: State<'_, DaemonClient>,
    workspace: String,
    document: String,
) -> CmdResult<()> {
    let request = Request::SaveWorkspace {
        workspace,
        document,
    };
    match client.request(request).await? {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Imagen de fondo del lienzo en binario (vacía si no hay ninguna).
#[tauri::command]
pub async fn load_canvas_background(
    client: State<'_, DaemonClient>,
) -> CmdResult<tauri::ipc::Response> {
    match client.request(Request::LoadCanvasBackground).await? {
        Response::CanvasBackground { bytes } => {
            Ok(tauri::ipc::Response::new(bytes.unwrap_or_default()))
        }
        other => Err(unexpected(other)),
    }
}

/// Guarda la imagen de fondo del lienzo (cuerpo binario del `invoke`); vacía, la quita.
#[tauri::command]
pub async fn save_canvas_background(
    client: State<'_, DaemonClient>,
    request: tauri::ipc::Request<'_>,
) -> CmdResult<()> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("se esperaba la imagen en binario".into());
    };
    let bytes = (!bytes.is_empty()).then(|| bytes.clone());
    match client
        .request(Request::SaveCanvasBackground { bytes })
        .await?
    {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Ajustes guardados en el daemon (JSON), o `None` si no hay.
/// Busca cada comando en el PATH del daemon; `None` si no está.
#[tauri::command]
pub async fn find_commands(
    client: State<'_, DaemonClient>,
    names: Vec<String>,
) -> CmdResult<Vec<Option<String>>> {
    match client.request(Request::FindCommands { names }).await? {
        Response::Commands { paths } => Ok(paths),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn load_settings(client: State<'_, DaemonClient>) -> CmdResult<Option<String>> {
    match client.request(Request::LoadSettings).await? {
        Response::Settings { document } => Ok(document),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn save_settings(client: State<'_, DaemonClient>, document: String) -> CmdResult<()> {
    match client.request(Request::SaveSettings { document }).await? {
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

/// Guarda una imagen pegada (cuerpo binario del `invoke`) y devuelve su ruta absoluta.
/// La extensión llega en el encabezado `x-image-ext`. La guarda el daemon (`paste.rs`).
#[tauri::command]
pub async fn save_pasted_image(
    client: State<'_, DaemonClient>,
    request: tauri::ipc::Request<'_>,
) -> CmdResult<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("se esperaba la imagen en binario".into());
    };
    let extension = request
        .headers()
        .get("x-image-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("png")
        .to_string();
    let request = Request::SavePastedImage {
        bytes: bytes.clone(),
        extension,
    };
    match client.request(request).await? {
        Response::Path(path) => Ok(path),
        other => Err(unexpected(other)),
    }
}

/// Cambia el nombre visible de una sesión; devuelve la sesión con el nombre ya recortado.
#[tauri::command]
pub async fn rename_session(
    client: State<'_, DaemonClient>,
    session_id: String,
    title: String,
) -> CmdResult<SessionInfo> {
    let request = Request::RenameSession {
        session: SessionId(session_id),
        title,
    };
    match client.request(request).await? {
        Response::Session(info) => Ok(info),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn list_dir(client: State<'_, DaemonClient>, path: String) -> CmdResult<Vec<DirEntry>> {
    match client.request(Request::ListDir { path }).await? {
        Response::DirEntries(entries) => Ok(entries),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn read_file(client: State<'_, DaemonClient>, path: String) -> CmdResult<FileContent> {
    match client.request(Request::ReadFile { path }).await? {
        Response::File(file) => Ok(file),
        other => Err(unexpected(other)),
    }
}

/// Resultado de guardar: la nueva fecha de modificación, o que el archivo cambió en disco.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SaveResult {
    Saved { modified: Option<i64> },
    Conflict,
}

#[tauri::command]
pub async fn write_file(
    client: State<'_, DaemonClient>,
    path: String,
    text: String,
    expected_modified: Option<i64>,
) -> CmdResult<SaveResult> {
    let request = Request::WriteFile {
        path,
        text,
        expected_modified,
    };
    match client.request(request).await? {
        Response::Modified(modified) => Ok(SaveResult::Saved { modified }),
        Response::FileChanged => Ok(SaveResult::Conflict),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn file_modified(
    client: State<'_, DaemonClient>,
    path: String,
) -> CmdResult<Option<i64>> {
    match client.request(Request::FileModified { path }).await? {
        Response::Modified(modified) => Ok(modified),
        other => Err(unexpected(other)),
    }
}

/// Estado de git del repositorio de la carpeta del explorador; `None` si no es un repositorio.
#[tauri::command]
pub async fn git_status(
    client: State<'_, DaemonClient>,
    path: String,
) -> CmdResult<Option<GitStatus>> {
    match client.request(Request::GitStatus { path }).await? {
        Response::GitStatus(status) => Ok(status),
        other => Err(unexpected(other)),
    }
}

/// Rama y cambios para el panel de git; `None` si la carpeta no es un repositorio.
#[tauri::command]
pub async fn git_panel(
    client: State<'_, DaemonClient>,
    path: String,
) -> CmdResult<Option<GitPanel>> {
    match client.request(Request::GitPanel { path }).await? {
        Response::GitPanel(panel) => Ok(panel),
        other => Err(unexpected(other)),
    }
}

/// Diff unificado de un archivo contra el último commit (vacío si no tiene cambios ni historia).
#[tauri::command]
pub async fn git_file_diff(client: State<'_, DaemonClient>, path: String) -> CmdResult<String> {
    match client.request(Request::GitFileDiff { path }).await? {
        Response::Text(diff) => Ok(diff),
        other => Err(unexpected(other)),
    }
}

#[tauri::command]
pub async fn git_stage(
    client: State<'_, DaemonClient>,
    root: String,
    paths: Vec<String>,
    stage: bool,
) -> CmdResult<()> {
    ok(client
        .request(Request::GitStage { root, paths, stage })
        .await?)
}

#[tauri::command]
pub async fn git_commit(
    client: State<'_, DaemonClient>,
    root: String,
    message: String,
    push: bool,
) -> CmdResult<()> {
    ok(client
        .request(Request::GitCommit {
            root,
            message,
            push,
        })
        .await?)
}

#[tauri::command]
pub async fn git_push(client: State<'_, DaemonClient>, root: String) -> CmdResult<()> {
    ok(client.request(Request::GitPush { root }).await?)
}

/// Mensaje de commit que sugiere Claude para los cambios del repositorio.
#[tauri::command]
pub async fn suggest_commit_message(
    client: State<'_, DaemonClient>,
    root: String,
) -> CmdResult<String> {
    match client
        .request(Request::SuggestCommitMessage { root })
        .await?
    {
        Response::Text(text) => Ok(text),
        other => Err(unexpected(other)),
    }
}

/// Bytes de una imagen: llegan a la interfaz como `ArrayBuffer` (sin pasar por JSON).
#[tauri::command]
pub async fn read_image(
    client: State<'_, DaemonClient>,
    path: String,
) -> CmdResult<tauri::ipc::Response> {
    match client.request(Request::ReadImage { path }).await? {
        Response::Bytes(bytes) => Ok(tauri::ipc::Response::new(bytes)),
        other => Err(unexpected(other)),
    }
}

/// Conversaciones de Claude Code iniciadas en la carpeta `cwd` (vista Chat).
#[tauri::command]
pub async fn list_chats(
    client: State<'_, DaemonClient>,
    cwd: String,
) -> CmdResult<Vec<ChatConversation>> {
    match client.request(Request::ListChats { cwd }).await? {
        Response::Chats(list) => Ok(list),
        other => Err(unexpected(other)),
    }
}

/// Mensajes de una conversación desde la posición `from` (vista Chat).
#[tauri::command]
pub async fn read_chat(
    client: State<'_, DaemonClient>,
    conversation: String,
    from: u64,
    max_entries: u32,
) -> CmdResult<ChatChunk> {
    let request = Request::ReadChat {
        conversation,
        from,
        max_entries,
    };
    match client.request(request).await? {
        Response::ChatChunk(chunk) => Ok(chunk),
        other => Err(unexpected(other)),
    }
}

/// Abre el navegador del nodo `id` (o da el que ya está abierto). ADR 0015.
#[tauri::command]
pub async fn start_browser(client: State<'_, DaemonClient>, id: String) -> CmdResult<BrowserInfo> {
    match client.request(Request::StartBrowser { id }).await? {
        Response::Browser(info) => Ok(info),
        other => Err(unexpected(other)),
    }
}

/// El usuario toma (o devuelve) el control del navegador `id`: mientras, el agente espera.
#[tauri::command]
pub async fn set_browser_control(
    client: State<'_, DaemonClient>,
    id: String,
    control: bool,
) -> CmdResult<()> {
    match client
        .request(Request::SetBrowserControl { id, control })
        .await?
    {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Abre `url` en el navegador de siempre del usuario.
#[tauri::command]
pub async fn open_url(client: State<'_, DaemonClient>, url: String) -> CmdResult<()> {
    match client.request(Request::OpenUrl { url }).await? {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Cierra el navegador `id`; con `forget`, borra también su perfil.
#[tauri::command]
pub async fn stop_browser(
    client: State<'_, DaemonClient>,
    id: String,
    forget: bool,
) -> CmdResult<()> {
    match client.request(Request::StopBrowser { id, forget }).await? {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

/// Conversaciones de `cwd` donde aparece `query` (vista Chat).
#[tauri::command]
pub async fn search_chats(
    client: State<'_, DaemonClient>,
    cwd: String,
    query: String,
) -> CmdResult<Vec<ChatHit>> {
    match client.request(Request::SearchChats { cwd, query }).await? {
        Response::ChatHits(hits) => Ok(hits),
        other => Err(unexpected(other)),
    }
}

/// Notas y carpetas de la bóveda (rutas relativas con `/`).
#[tauri::command]
pub async fn list_notes(
    client: State<'_, DaemonClient>,
    vault: String,
) -> CmdResult<Vec<NoteEntry>> {
    match client.request(Request::ListNotes { vault }).await? {
        Response::Notes(entries) => Ok(entries),
        other => Err(unexpected(other)),
    }
}

/// Enlaces que salen de las notas de la bóveda (de todas, o solo de `paths`).
#[tauri::command]
pub async fn note_links(
    client: State<'_, DaemonClient>,
    vault: String,
    paths: Option<Vec<String>>,
) -> CmdResult<Vec<NoteLinks>> {
    match client.request(Request::NoteLinks { vault, paths }).await? {
        Response::NoteLinks(links) => Ok(links),
        other => Err(unexpected(other)),
    }
}

/// Busca un texto dentro de las notas de la bóveda (lo hace el daemon).
#[tauri::command]
pub async fn search_notes(
    client: State<'_, DaemonClient>,
    vault: String,
    query: String,
    limit: Option<u32>,
) -> CmdResult<Vec<NoteMatch>> {
    match client
        .request(Request::SearchNotes {
            vault,
            query,
            limit,
        })
        .await?
    {
        Response::NoteMatches(found) => Ok(found),
        other => Err(unexpected(other)),
    }
}

/// Muestra un archivo o carpeta en el explorador del sistema (Explorador de Windows o Finder),
/// con el elemento ya seleccionado. Es de la ventana, no del dominio: no pasa por el daemon.
#[tauri::command]
pub fn reveal_path(path: String) -> CmdResult<()> {
    let target = std::path::PathBuf::from(&path);
    if !target.is_absolute() {
        return Err(format!("se esperaba una ruta absoluta: {path}"));
    }
    #[cfg(windows)]
    let result = {
        use std::os::windows::process::CommandExt;
        // `explorer` quiere `/select,"ruta"` tal cual: sin las comillas que agrega Rust.
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", target.display()))
            .spawn()
    };
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open")
        .arg("-R")
        .arg(&target)
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open")
        .arg(target.parent().unwrap_or(&target))
        .spawn();
    result
        .map(|_| ())
        .map_err(|e| format!("no se pudo mostrar {path}: {e}"))
}

/// Vigila la bóveda (o deja de hacerlo con `None`): los cambios llegan como `notes-changed`.
#[tauri::command]
pub async fn watch_notes(client: State<'_, DaemonClient>, vault: Option<String>) -> CmdResult<()> {
    ok(client.request(Request::WatchNotes { vault }).await?)
}

/// Crea un archivo vacío o una carpeta; falla si ya existe.
#[tauri::command]
pub async fn create_entry(
    client: State<'_, DaemonClient>,
    path: String,
    dir: bool,
) -> CmdResult<()> {
    ok(client.request(Request::CreateEntry { path, dir }).await?)
}

/// Renombra o mueve; falla si el destino ya existe.
#[tauri::command]
pub async fn rename_entry(
    client: State<'_, DaemonClient>,
    from: String,
    to: String,
) -> CmdResult<()> {
    ok(client.request(Request::RenameEntry { from, to }).await?)
}

/// Manda un archivo o carpeta a la papelera del sistema.
#[tauri::command]
pub async fn trash_entry(client: State<'_, DaemonClient>, path: String) -> CmdResult<()> {
    ok(client.request(Request::TrashEntry { path }).await?)
}

/// Tickets de la Integración DPA (solo lectura): el daemon hace el GET a BCM con el token.
#[tauri::command]
pub async fn dpa_tickets(client: State<'_, DaemonClient>, token: String) -> CmdResult<DpaFetch> {
    match client.request(Request::DpaTickets { token }).await? {
        Response::DpaTickets(fetch) => Ok(fetch),
        other => Err(unexpected(other)),
    }
}

fn ok(response: Response) -> CmdResult<()> {
    match response {
        Response::Ok => Ok(()),
        other => Err(unexpected(other)),
    }
}

fn unexpected(response: Response) -> String {
    format!("respuesta inesperada del daemon: {response:?}")
}
