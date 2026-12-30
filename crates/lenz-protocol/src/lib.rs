//! Contrato entre la app de Lenz y `lenz-daemon`.
//!
//! Cada frame en el pipe/socket es: longitud `u32` big-endian + payload MessagePack (ver [`frame`]).
//! Si cambias cualquier tipo de este archivo, sube [`PROTOCOL_VERSION`].

pub mod frame;
pub mod paths;
pub mod transport;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Versión del protocolo. Se compara en el handshake; si no coincide, la app reinicia el daemon.
pub const PROTOCOL_VERSION: u32 = 28;

/// La versión más vieja del daemon con la que este cliente sabe hablar. Un daemon compatible
/// (de esta versión o más nueva) no se reinicia mientras tenga terminales abiertas: reiniciarlo
/// mata sus procesos. Los cambios aditivos (campos nuevos con `#[serde(default)]`) no la suben;
/// un cambio que un daemon viejo no entienda, sí.
///
/// 20: pedidos de la vista Notas (`ListNotes`, `WatchNotes`, `CreateEntry`…). Un daemon viejo
/// no los entiende y cortaría la conexión, así que no se sigue usando.
/// 21: `NoteLinks` (enlaces entre notas), por la misma razón.
/// 22: `SearchNotes` (buscar dentro del texto de las notas), por la misma razón.
/// 24: `DpaTickets` (tickets de la Integración DPA), por la misma razón.
/// 25 no la sube: el plan del agente (`plan` en `SetAgentState`, `SessionInfo` y
/// `Event::AgentState`) son campos con `#[serde(default)]` que un daemon viejo ignora, y
/// `UpdatePlan` lo manda solo el comando `lenz plan`, que es del mismo build que su daemon.
/// 26: `ListChats` y `ReadChat` (vista Chat). Un daemon viejo no los entiende.
/// 27 también suma `tool` (la herramienta en curso) en `SessionInfo`, `SetAgentState` y
/// `Event::AgentState`, con `#[serde(default)]`.
/// 27: `SearchChats` (buscar dentro de las conversaciones). Un daemon viejo no lo entiende.
/// También suma `preview` en `ChatConversation` y `model`, `git_branch` y `context_tokens` en
/// `ChatChunk`, con `#[serde(default)]`.
/// 28: `StartBrowser`, `SessionBrowser` y `StopBrowser`, y `Event::BrowserOpened` (navegador del
/// agente, ADR 0015), y `SessionTask` (`lenz task`). Un daemon viejo no los entiende.
pub const MIN_DAEMON_PROTOCOL: u32 = 28;

/// Identificador de una sesión de terminal administrada por el daemon.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct SessionId(pub String);

impl std::fmt::Display for SessionId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// Estado público de una sesión. También se envía tal cual a la UI (JSON en camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: SessionId,
    pub title: String,
    /// El usuario le puso nombre en Lenz (si no, la UI muestra el título que ponga el programa).
    #[serde(default)]
    pub renamed: bool,
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    pub exited: bool,
    pub exit_code: Option<i32>,
    /// Qué está haciendo el agente, según sus hooks; `None` si no informó nada (p. ej. una shell).
    #[serde(default)]
    pub agent_state: Option<AgentState>,
    /// Agente que corre en la sesión según sus hooks (`claude`), aunque se haya escrito a mano.
    #[serde(default)]
    pub agent: Option<String>,
    /// Última conversación de Claude Code en la sesión (su `session_id`): con ella se reanuda
    /// (`claude --resume`) cuando el proceso termina o el daemon se reinicia.
    #[serde(default)]
    pub conversation: Option<String>,
    /// Programa y argumentos con que se abrió (`None`: la shell por defecto). Con esto se
    /// reabre una pestaña dormida que no tiene conversación de Claude.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<Vec<String>>,
    /// Pestaña de una ejecución anterior del daemon: no tiene proceso, solo se puede reanudar
    /// su conversación o cerrar.
    #[serde(default)]
    pub dormant: bool,
    /// Plan del agente (su lista de pasos, según sus hooks), con los pasos borrados como
    /// [`PlanStatus::Deleted`]. La UI lo vuelca en la tarea conectada a la terminal en el lienzo.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub plan: Vec<PlanItem>,
    /// Herramienta que el agente está usando ahora (o para la que pide permiso), según sus
    /// hooks. `None` si no está usando ninguna.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool: Option<AgentTool>,
}

/// Una herramienta del agente en curso (hook `PreToolUse`). También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTool {
    /// `Bash`, `Read`, `Skill`…
    pub name: String,
    /// Su entrada en JSON (recortada).
    pub input: String,
}

/// Estado de un paso del plan de un agente.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanStatus {
    Pending,
    InProgress,
    Completed,
    /// El agente lo quitó de su plan: la UI quita el check que había creado.
    Deleted,
}

/// Un paso del plan de un agente. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanItem {
    /// Único en la sesión: incluye la conversación (`<conversación>:<id del agente>`).
    pub id: String,
    pub text: String,
    pub status: PlanStatus,
}

/// Una conversación de Claude Code en la lista de la vista Chat. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatConversation {
    /// El `session_id` de Claude Code (el nombre del archivo `<id>.jsonl`).
    pub id: String,
    /// El que le puso el usuario, el que generó Claude o el primer mensaje.
    pub title: String,
    /// Carpeta de la cuenta de Claude Code (`~/.claude`, `~/.claude-trabajo`…): para reanudarla
    /// con la misma (`CLAUDE_CONFIG_DIR`).
    pub account: String,
    /// Última modificación, en milisegundos desde 1970.
    pub modified_ms: i64,
    pub size: u64,
    /// El comienzo de la última respuesta de Claude, en una línea (para la lista).
    #[serde(default)]
    pub preview: Option<String>,
}

/// Quién escribió un mensaje de la conversación.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChatRole {
    User,
    Assistant,
}

/// Un pedazo de un mensaje. Va a la UI como `{ "type": "text", … }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ChatBlock {
    Text {
        text: String,
    },
    /// Razonamiento del agente (cuando Claude Code lo guarda; suele venir vacío).
    Thinking {
        text: String,
    },
    /// El agente usó una herramienta. `input` es el JSON de entrada (recortado).
    ToolUse {
        id: String,
        name: String,
        input: String,
    },
    /// Lo que devolvió la herramienta `tool_use_id` (recortado).
    ToolResult {
        tool_use_id: String,
        text: String,
        is_error: bool,
    },
    /// Una imagen (no se manda: solo se marca que estaba).
    Image,
}

/// Un mensaje de la conversación (una línea del `.jsonl`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatEntry {
    pub uuid: String,
    /// Id del mensaje de la API: una respuesta del agente llega en varias líneas con el mismo.
    pub message_id: Option<String>,
    pub role: ChatRole,
    /// Fecha ISO 8601 (como la escribe Claude Code).
    pub time: Option<String>,
    pub blocks: Vec<ChatBlock>,
}

/// Una conversación donde aparece lo buscado ([`Request::SearchChats`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatHit {
    pub id: String,
    /// El pedazo de mensaje donde aparece, en una línea.
    pub snippet: String,
}

/// Respuesta a [`Request::ReadChat`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatChunk {
    pub entries: Vec<ChatEntry>,
    /// Desde dónde seguir leyendo la próxima vez (bytes).
    pub offset: u64,
    /// Había más mensajes antes de los que vienen (se mandan solo los últimos).
    pub truncated: bool,
    /// Modelo de la última respuesta leída en este trozo (`None` si no hubo).
    #[serde(default)]
    pub model: Option<String>,
    /// Rama de git en la que estaba la conversación, según su último mensaje leído.
    #[serde(default)]
    pub git_branch: Option<String>,
    /// Tokens del contexto en la última respuesta leída (entrada + caché).
    #[serde(default)]
    pub context_tokens: Option<u64>,
}

/// Lo que cambió en el plan del agente, según un hook (ver `hooks.rs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum PlanChange {
    /// Un paso nuevo (`TaskCreate` de Claude Code).
    Add { id: String, text: String },
    /// Cambió el estado o el texto de un paso (`TaskUpdate`).
    Update {
        id: String,
        status: Option<PlanStatus>,
        text: Option<String>,
    },
    /// La lista entera (`TodoWrite` de versiones anteriores): lo que no venga queda borrado.
    Replace { items: Vec<PlanItem> },
}

/// Estado de un agente, informado por sus hooks (ver `crates/lenz-daemon/src/hooks.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentState {
    /// Procesando un pedido.
    Working,
    /// Espera al usuario (un permiso o una pregunta).
    NeedsInput,
    /// Terminó su turno.
    Done,
}

/// Tokens usados por un agente en una hora, con un modelo. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageBucket {
    /// Agente de CLI, p. ej. `claude`.
    pub provider: String,
    pub model: String,
    /// Inicio de la hora (UTC), en milisegundos desde 1970.
    pub hour_ms: i64,
    /// Último uso dentro de esa hora, en milisegundos desde 1970.
    pub last_ms: i64,
    /// Conversación de la que sale (el `sessionId` de Claude Code, el mismo que informan sus
    /// hooks como `SessionInfo::conversation`). `None` si el agente no la informa (Codex).
    #[serde(default)]
    pub conversation: Option<String>,
    /// Cuenta de Claude Code de la que sale (id de [`AccountLimits`]: su carpeta de
    /// configuración). `None` para los demás agentes.
    #[serde(default)]
    pub account: Option<String>,
    /// Respuestas del agente que entran en el grupo (para el promedio por respuesta).
    #[serde(default)]
    pub responses: u32,
    /// Veces que el agente llamó a cada herramienta (`Bash`, `Edit`, `Read`…). Solo Claude Code.
    #[serde(default)]
    pub tools: BTreeMap<String, u32>,
    pub input: u64,
    pub output: u64,
    pub cache_write: u64,
    pub cache_read: u64,
}

/// Una ventana de límite del plan de Claude (5 horas o semanal).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitWindow {
    /// Porcentaje usado, de 0 a 100.
    pub used_percent: f64,
    /// Cuándo se reinicia, en milisegundos desde 1970 (si Claude Code lo informó).
    pub resets_at_ms: Option<i64>,
}

/// Límites del plan de Claude, tal como los informa Claude Code a su línea de estado.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeLimits {
    /// La línea de estado de Lenz está registrada en la configuración de Claude Code.
    pub connected: bool,
    /// Hay otra línea de estado configurada: Lenz no la reemplaza.
    pub conflict: bool,
    /// Última vez que Claude Code mandó datos, en milisegundos desde 1970.
    pub updated_ms: Option<i64>,
    pub five_hour: Option<LimitWindow>,
    pub seven_day: Option<LimitWindow>,
    /// Cada cuenta de Claude Code del equipo (`~/.claude`, `~/.claude-trabajo`…), con sus
    /// límites. Los campos de arriba son los de la primera (la de `~/.claude`).
    #[serde(default)]
    pub accounts: Vec<AccountLimits>,
}

/// Una cuenta de Claude Code (una carpeta de configuración) y los límites de su plan.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountLimits {
    /// La carpeta de configuración, normalizada: identifica la cuenta en [`UsageBucket`].
    pub id: String,
    /// Lo que sigue a `.claude-` en el nombre de la carpeta (`trabajo`); `None` en `~/.claude`.
    pub name: Option<String>,
    /// Correo de la cuenta, si Claude Code lo guardó (solo se muestra en la app).
    pub email: Option<String>,
    pub connected: bool,
    pub conflict: bool,
    pub updated_ms: Option<i64>,
    pub five_hour: Option<LimitWindow>,
    pub seven_day: Option<LimitWindow>,
}

/// Una entrada de una carpeta, para el explorador. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_dir: bool,
    /// Bytes (0 en carpetas).
    pub size: u64,
    /// Carpeta pesada (`node_modules`, `.git`, …) que no conviene abrir sola.
    pub heavy: bool,
}

/// Estado de git del repositorio que contiene una carpeta. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    /// Raíz del repositorio, como la devuelve `git rev-parse --show-toplevel` (con `/`).
    pub root: String,
    /// Solo los archivos con cambios.
    pub files: Vec<GitFileStatus>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    /// Ruta relativa a la raíz, con `/`. Una carpeta nueva entera termina en `/`.
    pub path: String,
    pub change: GitChange,
}

/// Qué le pasó a un archivo, como las letras del explorador de VS Code (M, A, U, D, !).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GitChange {
    Modified,
    Added,
    Untracked,
    Deleted,
    Conflict,
}

/// Lo que muestra el panel de git: rama, commits por subir o bajar y cambios separados en
/// preparados (en el índice) y sin preparar. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPanel {
    /// Raíz del repositorio (con `/`).
    pub root: String,
    /// Rama actual; `None` si HEAD está suelto (detached).
    pub branch: Option<String>,
    /// Rama remota que sigue (`origin/main`); `None` si todavía no se subió.
    pub upstream: Option<String>,
    /// Commits locales que faltan subir.
    pub ahead: u32,
    /// Commits del remoto que faltan bajar.
    pub behind: u32,
    /// En el índice: entran en el próximo commit.
    pub staged: Vec<GitFileStatus>,
    /// Cambios sin preparar y archivos nuevos.
    pub changes: Vec<GitFileStatus>,
}

/// Un archivo leído para el editor. También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    /// `None` si no se puede abrir como texto (binario o muy grande); ver `reason`.
    pub text: Option<String>,
    pub reason: Option<String>,
    /// Fecha de modificación, en milisegundos desde 1970.
    pub modified: i64,
    pub size: u64,
}

/// Una nota o carpeta de la bóveda de notas (vista Notas). También va a la UI (JSON camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteEntry {
    /// Ruta relativa a la bóveda, siempre con `/` (`proyectos/lenz.md`).
    pub path: String,
    pub is_dir: bool,
    /// Fecha de modificación, en milisegundos desde 1970 (0 en carpetas).
    pub modified: i64,
}

/// Un enlace que sale de una nota: `[[destino]]` (Obsidian) o `[texto](destino.md)`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteLink {
    /// Destino tal como se escribió, sin `#sección` ni `|alias`. En un enlace Markdown, la ruta
    /// relativa a la carpeta de la nota, ya decodificada (`%20` → espacio).
    pub target: String,
    /// `true` si es un enlace Markdown (`[texto](destino.md)`); `false` si es `[[destino]]`.
    pub markdown: bool,
    /// Línea donde está (desde 1).
    pub line: u32,
    /// Texto de esa línea, recortado: lo que se muestra en los enlaces entrantes.
    pub context: String,
}

/// Una línea de una nota donde aparece lo que se buscó ([`Request::SearchNotes`]).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteMatch {
    /// Ruta relativa a la bóveda, con `/`.
    pub path: String,
    /// Línea, desde 1.
    pub line: u32,
    /// El texto alrededor de lo encontrado (recortado si la línea es larga).
    pub context: String,
}

/// Los enlaces de una nota de la bóveda.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteLinks {
    /// Ruta relativa a la bóveda, con `/`.
    pub path: String,
    pub links: Vec<NoteLink>,
    /// Categoría de la nota (`categoria:` o `category:` en el frontmatter): da el color en el
    /// grafo. Campo nuevo del protocolo 22; un daemon viejo no lo manda.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// Cuadrante del grafo donde se dejó la nota (`zona:` en el frontmatter). Protocolo 22.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zone: Option<String>,
}

/// Un ticket de la base Data & DPA de BCM (Integración DPA). Solo lectura.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpaTicket {
    /// `TICKET ID` (DPA-AAAAMM-NNN). No se muestra: identifica la tarjeta.
    pub code: String,
    /// `RESUMEN`.
    pub summary: String,
    /// `DETALLE`, en texto plano (sin HTML), para el detalle del ticket en el Tablero.
    pub detail: Option<String>,
    /// `ESTADO`, tal como viene de BCM: cada estado es una columna del Tablero.
    pub status: String,
    /// `CLIENTE`.
    pub client: Option<String>,
    /// `CREACIÓN`, como la manda BCM (fecha y hora en texto).
    pub created: Option<String>,
}

/// Por qué no se pudieron traer los tickets de la Integración DPA.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "detail")]
pub enum DpaError {
    /// BCM rechazó el token (vencido, mal copiado o sin acceso a la base).
    Auth,
    /// No se llegó a BCM (sin red, proxy, tiempo agotado).
    Network(String),
    /// BCM respondió con un error o algo que no se entiende.
    Api(String),
}

/// Respuesta a [`Request::DpaTickets`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpaFetch {
    pub tickets: Vec<DpaTicket>,
    pub error: Option<DpaError>,
}

/// Mensaje app → daemon. `id` se repite en la [`Response`] correspondiente.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClientMessage {
    pub id: u64,
    pub request: Request,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Request {
    Hello {
        protocol_version: u32,
    },
    ListSessions,
    /// `cwd` y `command` vacíos = shell por defecto en la carpeta del usuario.
    /// `env` agrega (o pisa) variables de entorno del proceso, p. ej. las de un perfil de agente.
    CreateSession {
        cwd: Option<String>,
        command: Option<Vec<String>>,
        #[serde(default)]
        env: Vec<(String, String)>,
        /// Nombre visible (p. ej. el del perfil); sin él, el del programa.
        #[serde(default)]
        title: Option<String>,
        cols: u16,
        rows: u16,
    },
    WriteInput {
        session: SessionId,
        #[serde(with = "serde_bytes")]
        bytes: Vec<u8>,
    },
    Resize {
        session: SessionId,
        cols: u16,
        rows: u16,
    },
    /// Empieza a recibir eventos de la sesión. El primero siempre es [`Event::Snapshot`].
    Subscribe {
        session: SessionId,
    },
    Unsubscribe {
        session: SessionId,
    },
    /// Cambia el nombre visible de la sesión. Responde [`Response::Session`] con el nombre ya
    /// recortado (sin espacios a los lados, hasta 60 caracteres).
    RenameSession {
        session: SessionId,
        title: String,
    },
    /// Mata el proceso y elimina la sesión.
    CloseSession {
        session: SessionId,
    },
    /// Devuelve el último lienzo guardado con ese id ([`Response::Canvas`]). Hay uno por proyecto;
    /// `"main"` es el de antes de los proyectos.
    LoadCanvas {
        canvas: String,
    },
    /// Guarda un lienzo completo (nodos, conexiones, grupos, viewport).
    /// `document` es JSON opaco para el daemon: el esquema lo define la UI.
    SaveCanvas {
        canvas: String,
        document: String,
    },
    /// Devuelve la vista Terminal guardada de un proyecto ([`Response::Workspace`]): paneles,
    /// orden de las pestañas y grupos. Hay una por proyecto (el id es el del proyecto).
    LoadWorkspace {
        workspace: String,
    },
    /// Guarda la vista Terminal de un proyecto. `document` es JSON opaco para el daemon: el
    /// esquema lo define la UI.
    SaveWorkspace {
        workspace: String,
        document: String,
    },
    /// Devuelve la imagen de fondo del lienzo ([`Response::CanvasBackground`]).
    LoadCanvasBackground,
    /// Guarda la imagen de fondo del lienzo (PNG, JPG o WebP). `None` la quita.
    SaveCanvasBackground {
        #[serde(with = "serde_bytes")]
        bytes: Option<Vec<u8>>,
    },
    /// Busca cada comando en el PATH del daemon (el mismo con el que lanza las sesiones).
    /// Responde [`Response::Commands`] con la ruta encontrada o `None`, en el mismo orden.
    FindCommands {
        names: Vec<String>,
    },
    /// Devuelve los ajustes guardados ([`Response::Settings`]).
    LoadSettings,
    /// Guarda los ajustes de la app (idioma, tema…). `document` es JSON opaco para el daemon.
    SaveSettings {
        document: String,
    },
    /// Uso de tokens de los agentes desde `since_ms`, leído de sus registros locales.
    AgentUsage {
        since_ms: i64,
    },
    /// Límites del plan de Claude ([`Response::ClaudeLimits`]).
    ClaudeLimits,
    /// Registra (o quita) la línea de estado de Lenz en la configuración de Claude Code.
    SetClaudeStatusline {
        enabled: bool,
    },
    /// Tickets del dueño del `token` en la base Data & DPA de BCM, solo con GET
    /// ([`Response::DpaTickets`]). El daemon no guarda el token: lo manda la app en cada pedido.
    DpaTickets {
        token: String,
    },
    /// Contenido de una carpeta (ruta absoluta): primero carpetas, después archivos.
    ListDir {
        path: String,
    },
    /// Lee un archivo de texto (ruta absoluta) para el editor.
    ReadFile {
        path: String,
    },
    /// Guarda un archivo. Si `expected_modified` no coincide con el disco, no lo pisa y responde
    /// [`Response::FileChanged`]: alguien más (p. ej. un agente) lo cambió mientras se editaba.
    WriteFile {
        path: String,
        text: String,
        expected_modified: Option<i64>,
    },
    /// Fecha de modificación de un archivo ([`Response::Modified`]); `None` si ya no existe.
    FileModified {
        path: String,
    },
    /// Estado de git del repositorio que contiene `path` ([`Response::GitStatus`]).
    GitStatus {
        path: String,
    },
    /// Rama y cambios del repositorio que contiene `path` ([`Response::GitPanel`]).
    GitPanel {
        path: String,
    },
    /// Diff unificado del archivo `path` (ruta absoluta) contra el último commit
    /// ([`Response::Text`]); vacío si no tiene cambios o no tiene historia en git.
    GitFileDiff {
        path: String,
    },
    /// Prepara (`stage = true`) o saca del índice archivos del repositorio `root`.
    GitStage {
        root: String,
        paths: Vec<String>,
        stage: bool,
    },
    /// Hace commit de lo preparado (si no hay nada preparado, de todo) y, con `push`, lo sube.
    GitCommit {
        root: String,
        message: String,
        push: bool,
    },
    /// Sube los commits pendientes de la rama actual.
    GitPush {
        root: String,
    },
    /// Le pide a Claude Code un mensaje de commit para los cambios ([`Response::Text`]).
    SuggestCommitMessage {
        root: String,
    },
    /// Bytes de una imagen (ruta absoluta) para la vista previa del editor ([`Response::Bytes`]).
    ReadImage {
        path: String,
    },
    /// Guarda una imagen pegada en una terminal en un archivo temporal ([`Response::Path`]):
    /// los agentes de CLI aceptan la ruta. `extension` sin punto (`png`, `jpg`, `gif`, `webp`).
    SavePastedImage {
        #[serde(with = "serde_bytes")]
        bytes: Vec<u8>,
        extension: String,
    },
    /// Notas (`.md`) y carpetas de la bóveda `vault` (ruta absoluta), recorrida entera
    /// ([`Response::Notes`]). Se saltan las carpetas ocultas (`.obsidian`, `.git`, `.trash`).
    ListNotes {
        vault: String,
    },
    /// Enlaces que salen de las notas de la bóveda ([`Response::NoteLinks`]). Con `paths`
    /// (relativas, con `/`), solo de esas; sin él, de todas. Las que ya no existen no vienen.
    NoteLinks {
        vault: String,
        #[serde(default)]
        paths: Option<Vec<String>>,
    },
    /// Busca `query` dentro del texto de las notas de la bóveda, sin distinguir mayúsculas
    /// ([`Response::NoteMatches`]). Hasta `limit` coincidencias (y unas pocas por nota).
    SearchNotes {
        vault: String,
        query: String,
        #[serde(default)]
        limit: Option<u32>,
    },
    /// Vigila la bóveda y avisa con [`Event::NotesChanged`] cuando algo cambia en disco (Lenz,
    /// Obsidian, un agente). `None` deja de vigilar. Hay una sola bóveda para todo Lenz.
    WatchNotes {
        vault: Option<String>,
    },
    /// Crea un archivo vacío (o una carpeta, con `dir`) en `path` (absoluta). Falla si ya existe.
    CreateEntry {
        path: String,
        dir: bool,
    },
    /// Renombra o mueve un archivo o carpeta (rutas absolutas). Falla si `to` ya existe.
    RenameEntry {
        from: String,
        to: String,
    },
    /// Manda un archivo o carpeta (ruta absoluta) a la papelera del sistema.
    TrashEntry {
        path: String,
    },
    /// Lo manda un hook del agente que corre en la sesión (`lenz-daemon --hook …`).
    /// `None` borra el estado (sesión nueva del agente). Se reenvía a todos como [`Event::AgentState`].
    SetAgentState {
        session: SessionId,
        state: Option<AgentState>,
        /// El agente que corre (`claude`); `None` cuando terminó y queda la shell.
        #[serde(default)]
        agent: Option<String>,
        /// Conversación de Claude Code (`session_id` del hook); `None` deja la que había.
        #[serde(default)]
        conversation: Option<String>,
        /// Cambio en el plan del agente, si el hook fue de su lista de pasos.
        #[serde(default)]
        plan: Option<PlanChange>,
        /// La herramienta que va a usar (hook `PreToolUse`). Sin ella, la que había se olvida,
        /// salvo que el agente pida permiso (`NeedsInput`): es para esa.
        #[serde(default)]
        tool: Option<AgentTool>,
    },
    /// Cambia el plan del agente de la sesión: lo manda `lenz plan` (ver `plan_cli.rs`). Se
    /// reenvía a todos como [`Event::AgentState`]. Solo lo usa el comando, no la app.
    UpdatePlan {
        session: SessionId,
        change: PlanChange,
    },
    /// Conversaciones de Claude Code iniciadas en la carpeta `cwd` (vista Chat).
    ListChats {
        cwd: String,
    },
    /// Mensajes de una conversación desde la posición `from` (bytes; 0 = desde el principio, y
    /// llegan los últimos `max_entries`).
    ReadChat {
        conversation: String,
        from: u64,
        max_entries: u32,
    },
    /// Busca `query` (sin mayúsculas) en los mensajes de las conversaciones de `cwd`.
    SearchChats {
        cwd: String,
        query: String,
    },
    /// Abre el navegador del nodo `id` del lienzo (o da el que ya está abierto; ADR 0015).
    StartBrowser {
        id: String,
    },
    /// El navegador de la sesión `session` (lo pide el MCP del navegador de su Claude). Sin
    /// `start`, solo reserva su puerto (no lo abre); con `start`, lo abre si hace falta y, si lo
    /// abrió, avisa a la app con [`Event::BrowserOpened`].
    SessionBrowser {
        session: SessionId,
        start: bool,
    },
    /// La tarea conectada a la terminal `session` en el lienzo, en texto para el agente
    /// (`lenz task`). Responde [`Response::Text`].
    SessionTask {
        session: SessionId,
    },
    /// El usuario tomó (o devolvió) el control del navegador `id`. Mientras lo tiene, el agente no
    /// puede usarlo: `SessionBrowser { start: true }` responde un error que se lo explica.
    SetBrowserControl {
        id: String,
        control: bool,
    },
    /// El agente de `session` va a usar una herramienta del navegador (lo manda su MCP justo
    /// antes): la app lo muestra en el nodo. `target`: el elemento ("Agregar al carrito"),
    /// `text`: lo que escribe o la dirección que abre.
    BrowserActivity {
        session: SessionId,
        tool: String,
        target: Option<String>,
        text: Option<String>,
    },
    /// Abre `url` (http o https) en el navegador de siempre del usuario.
    OpenUrl {
        url: String,
    },
    /// Cierra el navegador `id`. `forget`: borra también su perfil (el nodo se quitó).
    StopBrowser {
        id: String,
        forget: bool,
    },
    /// Apaga el daemon (y todas sus sesiones).
    Shutdown,
}

/// Un navegador del agente abierto ([`Request::StartBrowser`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BrowserInfo {
    pub id: String,
    /// WebSocket del CDP del navegador (`ws://127.0.0.1:<port>/devtools/browser/…`).
    pub ws_url: String,
    pub port: u16,
    /// Archivo para `claude --mcp-config`: el MCP de Playwright conectado a este navegador.
    pub mcp_config: String,
    /// `Edge`, `Chrome`…
    pub browser: String,
}

/// Mensaje daemon → app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum ServerMessage {
    Response { id: u64, response: Response },
    Event(Event),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Response {
    Hello {
        protocol_version: u32,
        daemon_version: String,
        /// Identifica el binario que está corriendo; si no coincide con el de la app, se reinicia.
        build_id: String,
    },
    Session(SessionInfo),
    Sessions(Vec<SessionInfo>),
    /// `None` si todavía no se ha guardado ningún lienzo.
    Canvas {
        document: Option<String>,
    },
    /// `None` si todavía no se guardó la vista Terminal de ese proyecto.
    Workspace {
        document: Option<String>,
    },
    /// `None` si no hay imagen de fondo del lienzo.
    CanvasBackground {
        #[serde(with = "serde_bytes")]
        bytes: Option<Vec<u8>>,
    },
    /// Respuesta a [`Request::FindCommands`].
    Commands {
        paths: Vec<Option<String>>,
    },
    /// `None` si todavía no se ha guardado ningún ajuste.
    Settings {
        document: Option<String>,
    },
    AgentUsage(Vec<UsageBucket>),
    ClaudeLimits(ClaudeLimits),
    DpaTickets(DpaFetch),
    DirEntries(Vec<DirEntry>),
    /// Respuesta a [`Request::ListNotes`].
    Notes(Vec<NoteEntry>),
    /// Respuesta a [`Request::NoteLinks`].
    NoteLinks(Vec<NoteLinks>),
    /// Respuesta a [`Request::SearchNotes`].
    NoteMatches(Vec<NoteMatch>),
    /// Respuesta a [`Request::ListChats`].
    Chats(Vec<ChatConversation>),
    /// Respuesta a [`Request::ReadChat`].
    ChatChunk(ChatChunk),
    /// Respuesta a [`Request::SearchChats`]: las conversaciones donde aparece, la más reciente
    /// primero.
    ChatHits(Vec<ChatHit>),
    /// Respuesta a [`Request::StartBrowser`].
    Browser(BrowserInfo),
    File(FileContent),
    /// Fecha de modificación, en milisegundos desde 1970 (`None`: el archivo no existe).
    Modified(Option<i64>),
    /// Respuesta a [`Request::WriteFile`] cuando el archivo cambió en disco: no se guardó.
    FileChanged,
    /// Respuesta a [`Request::GitStatus`]; `None` si la carpeta no está en un repositorio.
    GitStatus(Option<GitStatus>),
    /// Respuesta a [`Request::GitPanel`]; `None` si la carpeta no está en un repositorio.
    GitPanel(Option<GitPanel>),
    /// Texto suelto (p. ej. el mensaje de commit sugerido).
    Text(String),
    /// Ruta absoluta de un archivo (p. ej. la imagen pegada que se guardó).
    Path(String),
    /// Bytes crudos (p. ej. una imagen).
    Bytes(#[serde(with = "serde_bytes")] Vec<u8>),
    Ok,
    Error {
        message: String,
    },
}

/// Eventos que el daemon emite a los clientes suscritos a una sesión.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Event {
    /// Contenido completo del scrollback. La UI debe limpiar la terminal antes de escribirlo.
    /// `cols`/`rows` es el tamaño actual del PTY: el scrollback se reproduce a ese tamaño (si no,
    /// las filas de más del repintado de ConPTY se van al historial como líneas vacías).
    Snapshot {
        session: SessionId,
        cols: u16,
        rows: u16,
        #[serde(with = "serde_bytes")]
        bytes: Vec<u8>,
    },
    /// Salida nueva del PTY, agrupada.
    Output {
        session: SessionId,
        #[serde(with = "serde_bytes")]
        bytes: Vec<u8>,
    },
    Exited {
        session: SessionId,
        exit_code: Option<i32>,
    },
    /// Cambió el estado del agente de una sesión. Va a todos los clientes, suscritos o no.
    AgentState {
        session: SessionId,
        state: Option<AgentState>,
        agent: Option<String>,
        /// Última conversación conocida de la sesión (para reanudarla).
        #[serde(default)]
        conversation: Option<String>,
        /// El plan entero, si cambió con este aviso (`None`: sigue igual).
        #[serde(default)]
        plan: Option<Vec<PlanItem>>,
        /// La herramienta en curso después de este aviso (`None`: ninguna).
        #[serde(default)]
        tool: Option<AgentTool>,
    },
    /// Algo cambió en la bóveda de notas vigilada ([`Request::WatchNotes`]). Va a todos los
    /// clientes. `paths`: rutas relativas a la bóveda con `/` (agrupadas, sin repetir).
    NotesChanged { vault: String, paths: Vec<String> },
    /// El Claude de `session` abrió su navegador ([`Request::SessionBrowser`]): la app muestra el
    /// nodo `id` junto a esa terminal.
    BrowserOpened { id: String, session: SessionId },
    /// El agente quiso usar el navegador `id` mientras el usuario tenía el control: quedó esperando.
    BrowserBlocked { id: String },
    /// El agente va a usar una herramienta en el navegador `id` ([`Request::BrowserActivity`]).
    BrowserActivity {
        id: String,
        tool: String,
        target: Option<String>,
        text: Option<String>,
    },
}

#[derive(Debug, thiserror::Error)]
pub enum CodecError {
    #[error("no se pudo serializar: {0}")]
    Encode(#[from] rmp_serde::encode::Error),
    #[error("no se pudo deserializar: {0}")]
    Decode(#[from] rmp_serde::decode::Error),
}

/// Serializa un mensaje a MessagePack (sin el prefijo de longitud).
pub fn encode<T: Serialize>(msg: &T) -> Result<Vec<u8>, CodecError> {
    Ok(rmp_serde::to_vec_named(msg)?)
}

/// Deserializa un mensaje desde MessagePack (sin el prefijo de longitud).
pub fn decode<'a, T: Deserialize<'a>>(bytes: &'a [u8]) -> Result<T, CodecError> {
    Ok(rmp_serde::from_slice(bytes)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_message_roundtrip() {
        let msg = ClientMessage {
            id: 7,
            request: Request::WriteInput {
                session: SessionId("s1".into()),
                bytes: b"ls\r".to_vec(),
            },
        };
        let bytes = encode(&msg).unwrap();
        assert_eq!(decode::<ClientMessage>(&bytes).unwrap(), msg);
    }

    #[test]
    fn server_event_roundtrip() {
        let msg = ServerMessage::Event(Event::Output {
            session: SessionId("s1".into()),
            bytes: vec![0x1b, b'[', b'm', 0xff],
        });
        let bytes = encode(&msg).unwrap();
        assert_eq!(decode::<ServerMessage>(&bytes).unwrap(), msg);
    }
}
