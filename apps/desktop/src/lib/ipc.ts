import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { homeDir, join } from "@tauri-apps/api/path";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { relaunch } from "@tauri-apps/plugin-process";
import { check as checkUpdate } from "@tauri-apps/plugin-updater";
import { decodeTerminalEvent, type TerminalEvent } from "@/terminal/terminal-events";

/**
 * Único punto de entrada de la UI hacia Tauri.
 * TODO: reemplazar por los bindings generados con tauri-specta (`src/bindings.ts`).
 */

/** Espejo de `lenz_protocol::SessionInfo`. */
export type SessionInfo = {
  id: string;
  title: string;
  /** El usuario le puso nombre en Lenz: pesa más que el título que ponga el programa. */
  renamed?: boolean;
  cwd: string;
  cols: number;
  rows: number;
  exited: boolean;
  exitCode: number | null;
  /** Lo que informan los hooks del agente; `null` o ausente si no informó nada. */
  agentState?: AgentState | null;
  /** Agente que corre según sus hooks (`claude`), aunque se haya escrito a mano en la shell. */
  agent?: string | null;
  /** Última conversación de Claude Code en la sesión: con ella se reanuda (`claude --resume`). */
  conversation?: string | null;
  /** De una ejecución anterior del daemon: sin proceso, solo se reanuda o se cierra. */
  dormant?: boolean;
  /** Programa con que se abrió (sin él, la shell por defecto): con esto se reabre una dormida. */
  command?: string[];
  /** Plan del agente según sus hooks (ausente si no armó ninguno). */
  plan?: PlanItem[];
  /** Herramienta que el agente está usando ahora (o para la que pide permiso). */
  tool?: AgentTool | null;
};

/** Espejo de `lenz_protocol::AgentState`. */
export type AgentState = "working" | "needsInput" | "done";

/** Espejo de `lenz_protocol::PlanStatus`. */
export type PlanStatus = "pending" | "inProgress" | "completed" | "deleted";

/** Espejo de `lenz_protocol::PlanItem`: un paso del plan de un agente. */
export type PlanItem = { id: string; text: string; status: PlanStatus };

/** `false` en `pnpm dev:web` (navegador sin Tauri). */
export const hasBackend = (): boolean => isTauri();

export const getAppVersion = () => invoke<string>("app_version");

export type AppInfo = {
  version: string;
  os: string;
  arch: string;
  /** `true` en `pnpm dev`. */
  dev: boolean;
  protocolVersion: number;
};

export const getAppInfo = () => invoke<AppInfo>("app_info");

export type DaemonInfo = { version: string; protocolVersion: number; buildId: string };

/** Versión del daemon que está corriendo. */
export const getDaemonInfo = () => invoke<DaemonInfo>("daemon_info");

/** Abre la carpeta de datos de Lenz (base de datos y `daemon.log`). */
export const openDataFolder = () => invoke<void>("open_data_folder");

export const listSessions = () => invoke<SessionInfo[]>("list_sessions");

/** Cómo lanzar una sesión; vacío = la shell por defecto en la carpeta del usuario. */
export type LaunchSpec = {
  command?: string[];
  env?: [string, string][];
  cwd?: string | null;
  title?: string;
};

export const createSession = (cols: number, rows: number, launch: LaunchSpec = {}) =>
  invoke<SessionInfo>("create_session", {
    cols,
    rows,
    command: launch.command ?? null,
    env: launch.env ?? null,
    cwd: launch.cwd ?? null,
    title: launch.title ?? null,
  });

/** Cambia el nombre visible de una sesión; devuelve la sesión con el nombre ya recortado. */
export const renameSession = (sessionId: string, title: string) =>
  invoke<SessionInfo>("rename_session", { sessionId, title });

/** Ruta de cada comando en el PATH del daemon, o `null` si no está. */
export const findCommands = (names: string[]) =>
  invoke<(string | null)[]>("find_commands", { names });

export const closeSession = (sessionId: string) => invoke<void>("close_session", { sessionId });

export const writeInput = (sessionId: string, data: string) =>
  invoke<void>("write_input", { sessionId, data });

/** Espejo de `lenz_protocol::UsageBucket`: tokens de un agente en una hora, con un modelo. */
export type UsageBucket = {
  provider: string;
  model: string;
  /** Inicio de la hora (UTC), en ms desde 1970. */
  hourMs: number;
  lastMs: number;
  /** Conversación de Claude Code de la que sale (`SessionInfo.conversation`); `null` en Codex. */
  conversation?: string | null;
  /** Cuenta de Claude Code de la que sale (`AccountLimits.id`); `null` en otros agentes. */
  account?: string | null;
  /** Respuestas del agente en el grupo. */
  responses?: number;
  /** Veces que llamó a cada herramienta (`Bash`, `Edit`…). Solo Claude Code. */
  tools?: Record<string, number>;
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
};

/** Uso de tokens de los agentes desde `sinceMs`, leído por el daemon de sus registros locales. */
export const agentUsage = (sinceMs: number) => invoke<UsageBucket[]>("agent_usage", { sinceMs });

/** Espejo de `lenz_protocol::LimitWindow`. */
export type LimitWindow = { usedPercent: number; resetsAtMs: number | null };

/** Espejo de `lenz_protocol::ClaudeLimits`: % del plan que informa Claude Code a su línea de estado. */
export type ClaudeLimits = {
  connected: boolean;
  conflict: boolean;
  updatedMs: number | null;
  fiveHour: LimitWindow | null;
  sevenDay: LimitWindow | null;
  /** Cada cuenta de Claude Code del equipo con sus límites (los campos de arriba: la primera). */
  accounts?: AccountLimits[];
};

/** Espejo de `lenz_protocol::AccountLimits`: una cuenta de Claude Code (su carpeta) y su plan. */
export type AccountLimits = {
  id: string;
  /** Lo que sigue a `.claude-` en su carpeta (`trabajo`); `null` en `~/.claude`. */
  name: string | null;
  email: string | null;
  connected: boolean;
  conflict: boolean;
  updatedMs: number | null;
  fiveHour: LimitWindow | null;
  sevenDay: LimitWindow | null;
};

export const claudeLimits = () => invoke<ClaudeLimits>("claude_limits");

/** Espejo de `lenz_protocol::DpaTicket`: un ticket de la base Data & DPA de BCM. */
export type DpaTicket = {
  /** `TICKET ID`: no se muestra, identifica la tarjeta. */
  code: string;
  summary: string;
  /** `DETALLE`, en texto plano. */
  detail: string | null;
  /** `ESTADO` tal como viene de BCM: cada uno es una columna del Tablero. */
  status: string;
  client: string | null;
  /** `CREACIÓN`, en texto como la manda BCM. */
  created: string | null;
};

/** Espejo de `lenz_protocol::DpaError`. */
export type DpaError =
  | { kind: "auth" }
  | { kind: "network"; detail: string }
  | { kind: "api"; detail: string };

/** Espejo de `lenz_protocol::DpaFetch`. */
export type DpaFetch = { tickets: DpaTicket[]; error: DpaError | null };

/** Tickets del dueño del token en DPA. Solo lectura: el daemon hace un GET a BCM. */
export const dpaTickets = (token: string) => invoke<DpaFetch>("dpa_tickets", { token });

/** Registra o quita la línea de estado de Lenz en el `settings.json` de cada cuenta de Claude Code. */
export const setClaudeStatusline = (enabled: boolean) =>
  invoke<ClaudeLimits>("set_claude_statusline", { enabled });

/** Último lienzo guardado en el daemon (JSON), o `null` si nunca se guardó. */
export const loadCanvas = (canvas: string) => invoke<string | null>("load_canvas", { canvas });

/** Guarda el lienzo completo en el daemon (SQLite). */
export const saveCanvas = (canvas: string, document: string) =>
  invoke<void>("save_canvas", { canvas, document });

/** Vista Terminal guardada de un proyecto (JSON), o `null` si nunca se guardó. */
export const loadWorkspace = (workspace: string) =>
  invoke<string | null>("load_workspace", { workspace });

/** Guarda la vista Terminal de un proyecto en el daemon (paneles, orden y grupos). */
export const saveWorkspace = (workspace: string, document: string) =>
  invoke<void>("save_workspace", { workspace, document });

/** Ajustes guardados en el daemon (JSON), o `null` si nunca se guardaron. */
/** Imagen de fondo del lienzo guardada en el daemon, o `null` si no hay. */
export const loadCanvasBackground = async (): Promise<Uint8Array<ArrayBuffer> | null> => {
  const buffer = await invoke<ArrayBuffer>("load_canvas_background");
  return buffer.byteLength > 0 ? new Uint8Array(buffer) : null;
};

/** Guarda la imagen de fondo del lienzo (va en binario); `null` la quita. */
export const saveCanvasBackground = (bytes: Uint8Array | null) =>
  invoke<void>("save_canvas_background", bytes ?? new Uint8Array());

export const loadSettings = () => invoke<string | null>("load_settings");

/** Guarda los ajustes de la app en el daemon (SQLite). */
export const saveSettings = (document: string) => invoke<void>("save_settings", { document });

/**
 * Guarda una imagen pegada en un archivo temporal y devuelve su ruta absoluta
 * (los agentes de CLI aceptan rutas de imágenes). Va en binario, no en JSON.
 */
export const savePastedImage = (bytes: Uint8Array, extension: string) =>
  invoke<string>("save_pasted_image", bytes, { headers: { "x-image-ext": extension } });

export const resizeSession = (sessionId: string, cols: number, rows: number) =>
  invoke<void>("resize_session", { sessionId, cols, rows });

/**
 * Se suscribe a la salida de una sesión. El primer evento siempre es un snapshot.
 * Devuelve la función para desuscribirse.
 */
export async function attachSession(
  sessionId: string,
  onEvent: (event: TerminalEvent) => void,
): Promise<() => Promise<void>> {
  const channel = new Channel<ArrayBuffer | number[]>();
  channel.onmessage = (raw) => {
    const event = decodeTerminalEvent(raw);
    if (event) onEvent(event);
  };
  const token = await invoke<number>("attach_session", { sessionId, onEvent: channel });
  return () => invoke<void>("detach_session", { sessionId, token });
}

/**
 * Controles de la ventana principal, para la barra de título propia
 * (en Windows la ventana va sin decoraciones nativas: `tauri.windows.conf.json`).
 */
export const appWindow = {
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  close: () => getCurrentWindow().close(),
  isMaximized: () => getCurrentWindow().isMaximized(),
  /** Pantalla completa (como F11 en un navegador): la app arranca así (`tauri.conf.json`). */
  toggleFullscreen: async () => {
    const win = getCurrentWindow();
    await win.setFullscreen(!(await win.isFullscreen()));
  },
  /** Empieza a mover la ventana con el mouse (el botón tiene que estar apretado). */
  startDragging: () => getCurrentWindow().startDragging(),
  isFullscreen: () => getCurrentWindow().isFullscreen(),
  setFullscreen: (on: boolean) => getCurrentWindow().setFullscreen(on),
  /** Avisa cada vez que cambia el tamaño (maximizar/restaurar incluidos). */
  onResized: (callback: () => void): Promise<UnlistenFn> =>
    getCurrentWindow().onResized(() => callback()),
};

/** Notificaciones del sistema (plugin de Tauri). */
export const systemNotification = {
  /** `true` si ya hay permiso o el usuario lo da ahora (en Windows ya viene dado). */
  ensurePermission: async (): Promise<boolean> =>
    (await isPermissionGranted()) || (await requestPermission()) === "granted",
  send: (title: string, body: string) => sendNotification({ title, body }),
};

/** Se dispara cuando se pierde la conexión con lenz-daemon. */
export const onDaemonDisconnected = (callback: () => void): Promise<UnlistenFn> =>
  listen("daemon-disconnected", callback);

/** Cambió el estado del agente de una sesión (sus hooks se lo avisaron al daemon). */
export const onAgentState = (
  callback: (
    session: string,
    state: AgentState | null,
    agent: string | null,
    conversation: string | null,
    /** El plan entero si cambió con este aviso; `null` si sigue igual. */
    plan: PlanItem[] | null,
    /** La herramienta en curso después del aviso (`null`: ninguna). */
    tool: AgentTool | null,
  ) => void,
): Promise<UnlistenFn> =>
  listen<{
    session: string;
    state: AgentState | null;
    agent: string | null;
    conversation: string | null;
    plan?: PlanItem[] | null;
    tool?: AgentTool | null;
  }>("agent-state", (e) =>
    callback(
      e.payload.session,
      e.payload.state,
      e.payload.agent,
      e.payload.conversation,
      e.payload.plan ?? null,
      e.payload.tool ?? null,
    ),
  );

/** Espejo de `lenz_protocol::AgentTool`: una herramienta del agente en curso. */
export type AgentTool = { name: string; input: string };

// ---------------------------------------------------------------------------------------------
// Explorador y editor: el disco lo maneja el daemon (`crates/lenz-daemon/src/files.rs`).
// ---------------------------------------------------------------------------------------------

/** Espejo de `lenz_protocol::DirEntry`. */
export type DirEntry = {
  name: string;
  isDir: boolean;
  size: number;
  /** Carpeta pesada (`node_modules`, `.git`, …) que no conviene abrir sola. */
  heavy: boolean;
};

/** Espejo de `lenz_protocol::FileContent`. */
type FileContent = {
  /** `null` si no se puede abrir como texto; ver `reason`. */
  text: string | null;
  reason: string | null;
  /** Milisegundos Unix. */
  modified: number;
  size: number;
};

/** Resultado de guardar (`commands::SaveResult`). */
type SaveResult = { kind: "saved"; modified: number | null } | { kind: "conflict" };

export const listDir = (path: string) => invoke<DirEntry[]>("list_dir", { path });

export const readFile = (path: string) => invoke<FileContent>("read_file", { path });

/** Guarda; si el archivo cambió en disco desde `expectedModified`, no lo pisa (`conflict`). */
export const writeFile = (path: string, text: string, expectedModified: number | null) =>
  invoke<SaveResult>("write_file", { path, text, expectedModified });

/** Fecha de modificación en disco, o `null` si el archivo ya no existe. */
export const fileModified = (path: string) => invoke<number | null>("file_modified", { path });

/** Espejo de `lenz_protocol::GitChange`. */
export type GitChange = "modified" | "added" | "untracked" | "deleted" | "conflict";

/** Espejo de `lenz_protocol::GitStatus`: rutas relativas a `root`, con `/`. */
export type GitStatus = {
  root: string;
  files: { path: string; change: GitChange }[];
};

/** Estado de git del repositorio de la carpeta, o `null` si no es un repositorio. */
export const gitStatus = (path: string) => invoke<GitStatus | null>("git_status", { path });

/** Espejo de `lenz_protocol::GitPanel`: lo que muestra el panel de git. */
export type GitPanel = {
  /** Raíz del repositorio, con `/`. */
  root: string;
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: GitStatus["files"];
  changes: GitStatus["files"];
};

export const gitPanel = (path: string) => invoke<GitPanel | null>("git_panel", { path });

/** Diff unificado de un archivo contra el último commit; `""` si no tiene cambios ni historia. */
export const gitFileDiff = (path: string) => invoke<string>("git_file_diff", { path });

/** Prepara (`stage`) o saca del índice archivos, con rutas relativas a `root`. */
export const gitStage = (root: string, paths: string[], stage: boolean) =>
  invoke<void>("git_stage", { root, paths, stage });

/** Commit de lo preparado (o de todo, si no hay nada preparado); con `push`, lo sube. */
export const gitCommit = (root: string, message: string, push: boolean) =>
  invoke<void>("git_commit", { root, message, push });

export const gitPush = (root: string) => invoke<void>("git_push", { root });

/** Mensaje de commit que sugiere Claude Code para los cambios. */
export const suggestCommitMessage = (root: string) =>
  invoke<string>("suggest_commit_message", { root });

/** Bytes de una imagen para la vista previa (llegan como `ArrayBuffer`, sin pasar por JSON). */
export const readImage = (path: string) => invoke<ArrayBuffer>("read_image", { path });

/** Diálogo del sistema para elegir uno o varios archivos. Vacío si se canceló. */
export async function pickFiles(title: string): Promise<string[]> {
  const picked = await openDialog({ directory: false, multiple: true, title });
  if (Array.isArray(picked)) return picked;
  return typeof picked === "string" ? [picked] : [];
}

/** Diálogo del sistema para elegir una carpeta. `null` si se canceló. */
export async function pickFolder(title: string): Promise<string | null> {
  const picked = await openDialog({ directory: true, multiple: false, title });
  return typeof picked === "string" ? picked : null;
}

/** ¿Sigue corriendo un daemon viejo porque tenía terminales abiertas? (ver ADR 0008) */
export const daemonUpdatePending = () => invoke<boolean>("daemon_update_pending");

/** Aplica la versión nueva del daemon ya: las terminales abiertas vuelven dormidas. */
export const restartDaemon = () => invoke<void>("restart_daemon");

// ---------------------------------------------------------------------------------------------
// Vista Chat: las conversaciones de Claude Code las lee el daemon (`chat.rs`, ADR 0013).
// ---------------------------------------------------------------------------------------------

/** Espejo de `lenz_protocol::ChatConversation`. */
export type ChatConversation = {
  id: string;
  title: string;
  /** Carpeta de la cuenta de Claude Code (`~/.claude`, `~/.claude-trabajo`…). */
  account: string;
  modifiedMs: number;
  size: number;
  /** El comienzo de la última respuesta de Claude, en una línea. */
  preview?: string | null;
};

/** Espejo de `lenz_protocol::ChatBlock`. */
export type ChatBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "toolUse"; id: string; name: string; input: string }
  | { type: "toolResult"; toolUseId: string; text: string; isError: boolean }
  | { type: "image" };

/** Espejo de `lenz_protocol::ChatEntry`. */
export type ChatEntry = {
  uuid: string;
  messageId: string | null;
  role: "user" | "assistant";
  time: string | null;
  blocks: ChatBlock[];
};

/** Espejo de `lenz_protocol::ChatChunk`. */
export type ChatChunk = {
  entries: ChatEntry[];
  offset: number;
  truncated: boolean;
  /** Lo último que se vio en este trozo (`null` si no venía). */
  model?: string | null;
  gitBranch?: string | null;
  contextTokens?: number | null;
};

/** Conversaciones de Claude Code iniciadas en la carpeta `cwd`, la más reciente primero. */
export const listChats = (cwd: string) => invoke<ChatConversation[]>("list_chats", { cwd });

/** Espejo de `lenz_protocol::ChatHit`: una conversación donde aparece lo buscado. */
export type ChatHit = { id: string; snippet: string };

/** Conversaciones de `cwd` con `query` en sus mensajes (sin mayúsculas). */
export const searchChats = (cwd: string, query: string) =>
  invoke<ChatHit[]>("search_chats", { cwd, query });

/** Espejo de `lenz_protocol::BrowserInfo`: un navegador del agente abierto (ADR 0015). */
export type BrowserInfo = {
  id: string;
  /** WebSocket del CDP del navegador. */
  ws_url: string;
  port: number;
  /** Archivo para `claude --mcp-config`. */
  mcp_config: string;
  /** `Edge`, `Chrome`… */
  browser: string;
};

/** El Claude de la sesión `session` abrió su navegador `id` (ADR 0015). */
export const onBrowserOpened = (
  callback: (id: string, session: string) => void,
): Promise<UnlistenFn> =>
  listen<{ id: string; session: string }>("browser-opened", (e) =>
    callback(e.payload.id, e.payload.session),
  );

/** Abre el navegador del nodo `id` (o da el que ya está abierto). */
export const startBrowser = (id: string) => invoke<BrowserInfo>("start_browser", { id });

/** El usuario toma (o devuelve) el control del navegador `id`: mientras, el agente espera. */
export const setBrowserControl = (id: string, control: boolean) =>
  invoke<void>("set_browser_control", { id, control });

/** El agente quiso usar el navegador `id` mientras el usuario lo tenía. */
export const onBrowserBlocked = (callback: (id: string) => void): Promise<UnlistenFn> =>
  listen<string>("browser-blocked", (e) => callback(e.payload));

/** Lo que el agente va a hacer en el navegador `id` (lo avisa su MCP justo antes). */
export type BrowserActivity = {
  id: string;
  tool: string;
  target: string | null;
  text: string | null;
};

export const onBrowserActivity = (
  callback: (activity: BrowserActivity) => void,
): Promise<UnlistenFn> => listen<BrowserActivity>("browser-activity", (e) => callback(e.payload));

/** Abre `url` en el navegador de siempre del usuario. */
export const openUrl = (url: string) => invoke<void>("open_url", { url });

/** Cierra el navegador `id`; con `forget`, borra también su perfil. */
export const stopBrowser = (id: string, forget: boolean) =>
  invoke<void>("stop_browser", { id, forget });

/**
 * Archivos arrastrados a la ventana desde el sistema: `over` mientras pasan por encima, `drop`
 * con sus rutas al soltarlos y `leave` si se van. Devuelve la función que deja de escuchar.
 */
export async function onFileDrop(
  handler: (event: { type: "over" | "drop" | "leave"; paths: string[] }) => void,
): Promise<() => void> {
  if (!hasBackend()) return () => {};
  return getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === "drop") handler({ type: "drop", paths: p.paths });
    else if (p.type === "leave") handler({ type: "leave", paths: [] });
    else handler({ type: "over", paths: p.type === "enter" ? p.paths : [] });
  });
}

/** Mensajes de una conversación desde `from` (bytes); con 0, los últimos `maxEntries`. */
export const readChat = (conversation: string, from: number, maxEntries: number) =>
  invoke<ChatChunk>("read_chat", { conversation, from, maxEntries });

// ---------------------------------------------------------------------------------------------
// Notas: la bóveda (carpeta de `.md`) la lee, vigila y cambia el daemon (`notes.rs`, `files.rs`).
// ---------------------------------------------------------------------------------------------

/** Espejo de `lenz_protocol::NoteEntry`. */
export type NoteEntry = {
  /** Relativa a la bóveda, siempre con `/`. */
  path: string;
  isDir: boolean;
  /** Milisegundos Unix (0 en carpetas). */
  modified: number;
};

/** Notas y carpetas de la bóveda (sin las ocultas, como `.obsidian`). */
export const listNotes = (vault: string) => invoke<NoteEntry[]>("list_notes", { vault });

/** Vigila la bóveda (`null` deja de vigilar). Si ya se vigila esa, no hace nada. */
export const watchNotes = (vault: string | null) => invoke<void>("watch_notes", { vault });

/** Crea un archivo vacío o una carpeta (ruta absoluta); falla si ya existe. */
export const createEntry = (path: string, dir: boolean) =>
  invoke<void>("create_entry", { path, dir });

/**
 * La carpeta de notas de Lenz. Siempre es la misma: no se elige, y se crea si no existe.
 * - Windows: en la raíz del disco del usuario, `C:\Lenz\Notas`. Si ahí no se puede crear (un
 *   equipo con permisos recortados), en su carpeta: `C:\Users\<usuario>\Lenz\Notas`.
 * - macOS: en la carpeta del usuario, `~/Lenz/Notas` (la raíz del disco no se puede escribir).
 * En desarrollo es `Lenz-dev`, para no tocar las notas de la app instalada.
 */
export async function ensureNotesVault(): Promise<string> {
  const app = import.meta.env.DEV ? "Lenz-dev" : "Lenz";
  const home = await homeDir();
  const drive = /^[A-Za-z]:[\\/]/.exec(home)?.[0];
  const bases = drive ? [drive, home] : [home];
  let lastError: unknown = null;
  for (const base of bases) {
    const root = await join(base, app);
    const vault = await join(root, "Notas");
    for (const dir of [root, vault]) {
      // Falla si ya existe, que es lo normal; si no se pudo crear, lo dice el listado de abajo.
      await createEntry(dir, true).catch(() => {});
    }
    try {
      await listDir(vault);
      return vault;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Renombra o mueve (rutas absolutas); falla si el destino ya existe. */
export const renameEntry = (from: string, to: string) => invoke<void>("rename_entry", { from, to });

/** Manda un archivo o carpeta a la papelera del sistema. */
export const trashEntry = (path: string) => invoke<void>("trash_entry", { path });

/** Carpeta del usuario (`C:\Users\…`, `/Users/…`). */
export const userHome = () => homeDir();

/** Une partes de una ruta con el separador del sistema. */
export const joinPath = (...parts: string[]) => join(...parts);

/** Algo cambió en la bóveda vigilada (Lenz, Obsidian, un agente…). Rutas relativas con `/`. */
export const onNotesChanged = (
  callback: (vault: string, paths: string[]) => void,
): Promise<UnlistenFn> =>
  listen<{ vault: string; paths: string[] }>("notes-changed", (e) =>
    callback(e.payload.vault, e.payload.paths),
  );

/** Espejo de `lenz_protocol::NoteLink`: un enlace que sale de una nota. */
export type NoteLink = {
  /** Como se escribió, sin `#sección` ni `|alias` (en Markdown, relativo y decodificado). */
  target: string;
  /** `[texto](destino.md)`; si no, `[[destino]]`. */
  markdown: boolean;
  /** Línea, desde 1. */
  line: number;
  /** Texto de esa línea, recortado. */
  context: string;
};

/** Espejo de `lenz_protocol::NoteLinks`. */
export type NoteLinks = {
  path: string;
  links: NoteLink[];
  /** `categoria:` del frontmatter (protocolo 22): da el color en el grafo. */
  category?: string | null;
  /** `zona:` del frontmatter (protocolo 22): el cuadrante del grafo donde se dejó la nota. */
  zone?: string | null;
};

/** Enlaces que salen de las notas (de todas, o solo de `paths`; las borradas no vienen). */
export const noteLinks = (vault: string, paths: string[] | null = null) =>
  invoke<NoteLinks[]>("note_links", { vault, paths });

/** Espejo de `lenz_protocol::NoteMatch`: una línea de una nota donde aparece lo buscado. */
export type NoteMatch = { path: string; line: number; context: string };

/** Busca `query` dentro del texto de las notas (sin distinguir mayúsculas; 2 letras o más). */
export const searchNotes = (vault: string, query: string, limit = 60) =>
  invoke<NoteMatch[]>("search_notes", { vault, query, limit });

/** Muestra un archivo o carpeta en el Explorador de Windows o el Finder, ya seleccionado. */
export const revealPath = (path: string) => invoke<void>("reveal_path", { path });

/** Versión nueva de Lenz publicada en `lenz-releases` (firmada; el plugin verifica la firma). */
export type AppUpdate = {
  version: string;
  /** Texto del release (las novedades de `CHANGELOG.md`), o `null` si no trae. */
  notes: string | null;
  /** Descarga e instala. `progress` va de 0 a 1, o `null` si no se sabe el tamaño. */
  install: (onProgress: (progress: number | null) => void) => Promise<void>;
};

/** `null` si ya es la última versión. */
export async function checkAppUpdate(): Promise<AppUpdate | null> {
  const update = await checkUpdate();
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body ?? null,
    install: (onProgress) => {
      let total: number | null = null;
      let done = 0;
      return update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? null;
        if (event.event === "Progress") {
          done += event.data.chunkLength;
          onProgress(total ? Math.min(1, done / total) : null);
        }
      });
    },
  };
}

/** Reinicia la app (después de instalar una actualización en macOS; en Windows el instalador la cierra). */
export const relaunchApp = () => relaunch();
