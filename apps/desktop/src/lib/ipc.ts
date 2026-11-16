import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { decodeTerminalEvent, type TerminalEvent } from "@/terminal/terminal-events";

/**
 * Único punto de entrada de la UI hacia Tauri.
 * TODO: reemplazar por los bindings generados con tauri-specta (`src/bindings.ts`).
 */

/** Espejo de `lenz_protocol::SessionInfo`. */
export type SessionInfo = {
  id: string;
  title: string;
  cwd: string;
  cols: number;
  rows: number;
  exited: boolean;
  exitCode: number | null;
};

/** `false` en `pnpm dev:web` (navegador sin Tauri). */
export const hasBackend = (): boolean => isTauri();

export const getAppVersion = () => invoke<string>("app_version");

export const listSessions = () => invoke<SessionInfo[]>("list_sessions");

export const createSession = (cols: number, rows: number) =>
  invoke<SessionInfo>("create_session", { cols, rows });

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
};

export const claudeLimits = () => invoke<ClaudeLimits>("claude_limits");

/** Registra o quita la línea de estado de Lenz en `~/.claude/settings.json`. */
export const setClaudeStatusline = (enabled: boolean) =>
  invoke<ClaudeLimits>("set_claude_statusline", { enabled });

/** Último lienzo guardado en el daemon (JSON), o `null` si nunca se guardó. */
export const loadCanvas = () => invoke<string | null>("load_canvas");

/** Guarda el lienzo completo en el daemon (SQLite). */
export const saveCanvas = (document: string) => invoke<void>("save_canvas", { document });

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
  /** Avisa cada vez que cambia el tamaño (maximizar/restaurar incluidos). */
  onResized: (callback: () => void): Promise<UnlistenFn> =>
    getCurrentWindow().onResized(() => callback()),
};

/** Se dispara cuando se pierde la conexión con lenz-daemon. */
export const onDaemonDisconnected = (callback: () => void): Promise<UnlistenFn> =>
  listen("daemon-disconnected", callback);
