/**
 * Formato de los ajustes que se guardan en el daemon (un documento JSON, como el lienzo).
 * Cada sección agrega sus claves cuando empieza a funcionar.
 */

import { type AgentProfile, BUILTIN_PROFILES, MAX_PROFILES, parseProfile } from "@/agents/profiles";
import { BACKGROUND_LIMITS } from "@/canvas/background-image";
import { parseShortcuts, type ShortcutMap } from "@/lib/shortcuts";
import { MAX_PROJECTS, newProject, type Project, parseProject } from "@/projects/projects";
import { SHELL_IDS, type ShellId } from "@/terminal/shells";
import {
  ACCENTS,
  DEFAULT_THEME,
  MAX_CUSTOM_THEMES,
  parseTheme,
  type ThemeDef,
  type ThemeMode,
} from "./appearance-options";

export type Language = "es" | "en";

/** Vistas del espacio de trabajo donde se puede entrar (Ajustes no cuenta). */
type MainView = "chat" | "canvas" | "notes" | "board";

const MAIN_VIEWS: readonly MainView[] = ["chat", "canvas", "notes", "board"];

/** Íconos que se le pueden poner a una columna del tablero (la misma familia de círculos). */
export const BOARD_ICONS = [
  "empty",
  "quarter",
  "half",
  "threeQuarter",
  "done",
  "dashed",
  "blocked",
  "paused",
  "lab",
] as const;
export type BoardIconId = (typeof BOARD_ICONS)[number];

/**
 * Una columna del tablero. `name` vacío: el nombre de fábrica de su id (`i18n`). Sin `icon`, el
 * de fábrica de su id (`defaultColumnIcon`).
 */
export type BoardColumn = { id: string; name: string; icon?: BoardIconId };

const COLUMN_ICONS: Record<string, BoardIconId> = {
  lab: "lab",
  todo: "empty",
  doing: "half",
  review: "threeQuarter",
  done: "done",
};
export const defaultColumnIcon = (id: string): BoardIconId => COLUMN_ICONS[id] ?? "dashed";

/**
 * Columnas de cierre: las que tienen el ícono de check, se llamen como se llamen. Una tarea en
 * ellas está terminada (compacta en el tablero, archivada a los 7 días, oculta en el lienzo).
 */
export const doneColumnIds = (columns: readonly BoardColumn[]): string[] =>
  columns.filter((c) => (c.icon ?? defaultColumnIcon(c.id)) === "done").map((c) => c.id);

/**
 * Columnas de laboratorio (ícono de matraz): ideas por aprobar o probar. Sus tareas viven solo en
 * el tablero: no se ven en el lienzo ni en su panel de Tareas.
 */
export const labColumnIds = (columns: readonly BoardColumn[]): string[] =>
  columns.filter((c) => c.icon === "lab").map((c) => c.id);

/** Columnas de fábrica del tablero (sus nombres están en `i18n`). */
export const DEFAULT_BOARD_COLUMNS: readonly BoardColumn[] = [
  { id: "lab", name: "", icon: "lab" },
  { id: "todo", name: "" },
  { id: "doing", name: "" },
  { id: "review", name: "" },
  { id: "done", name: "" },
];
export const MAX_BOARD_COLUMNS = 8;
export const MAX_COLUMN_NAME = 40;

type StartView = MainView | "last";

export type AppSettings = {
  v: 1;
  language: Language;
  /** Vista al entrar al espacio de trabajo. */
  startView: StartView;
  /** La última vista usada, para `startView: "last"`. */
  lastView: MainView;
  /** Notificación del sistema cuando un agente pide atención y la ventana no está al frente. */
  notify: boolean;
  /** Tono corto al terminar una tarea o cuando un agente queda listo. */
  sound: boolean;
  /** Buscar una versión nueva de Lenz al abrir (solo en la app instalada, no en desarrollo). */
  checkUpdates: boolean;
  /** Versión de Lenz de la última vez que se abrió: si cambia, se avisa "Lenz se actualizó". */
  lastVersion: string | null;
  /** Última versión nueva avisada con una notificación del sistema (una sola vez por versión). */
  notifiedUpdate: string | null;
  /** Ya vio la bienvenida (animación y configuración de la primera vez). */
  welcomed: boolean;
  /** Id del tema (de Lenz o importado). */
  theme: string;
  mode: ThemeMode;
  /** Id de `ACCENTS` o un color `#rrggbb`. */
  accent: string;
  /** Temas importados desde un `.json`. */
  customThemes: ThemeDef[];
  /** Perfiles de agentes (Proveedores). */
  profiles: AgentProfile[];
  /** Perfil que se lanza con "Nuevo agente" si no se elige otro. */
  defaultProfile: string;
  /** Shell de las terminales nuevas (las que no son un agente). */
  shell: ShellId;
  terminalFontSize: number;
  cursorStyle: CursorStyle;
  /** Líneas que guarda cada terminal para subir. */
  scrollback: number;
  copyOnSelect: boolean;
  /** Carpeta abierta en el explorador de la vista Terminal (la del proyecto activo). */
  explorerRoot: string | null;
  /** Proyectos de la vista Terminal (carpetas abiertas a la vez, con su ícono y color). */
  projects: Project[];
  /** Proyecto que se está viendo, o `null` si todavía no hay ninguno. */
  activeProject: string | null;
  /** El lienzo de antes de los proyectos (`"main"`) ya pasó al primer proyecto que lo abrió. */
  legacyCanvasMoved: boolean;
  /** Tamaño de letra del editor de archivos, en px. */
  editorFontSize: number;
  /** Ajuste de línea en el editor (sin desplazamiento horizontal). */
  editorWrap: boolean;
  /** Cómo se abre un Markdown: solo código, código y vista previa, o solo la vista. */
  markdownView: MarkdownView;
  /** Terminales del lienzo con xterm a la vez (el resto, vista previa). */
  liveTerminals: number;
  /** Zoom mínimo (en %) para que una terminal del lienzo esté en vivo. */
  liveMinZoom: number;
  canvasSnap: boolean;
  minimap: boolean;
  /** Uso de tokens y límites del plan en la esquina del lienzo. */
  showUsage: boolean;
  /** Cuánto se oscurece la imagen de fondo del lienzo, en %. (La imagen la guarda el daemon.) */
  canvasDim: number;
  /** Desenfoque del fondo, en px. */
  canvasBlur: number;
  /** Grilla de puntos encima de la imagen de fondo. */
  canvasDots: boolean;
  /** Atajos cambiados por el usuario; los que no están usan su combinación de siempre. */
  shortcuts: ShortcutMap;
  /** Carpeta de notas (bóveda) de la vista Notas: una sola para todo Lenz. */
  notesVault: string | null;
  /** Notas abiertas en pestañas (rutas relativas a la bóveda, con `/`), para volver a ellas. */
  notesTabs: string[];
  /** Nota a la vista entre `notesTabs`. */
  notesActive: string | null;
  /** Orden del árbol de notas: por nombre o las modificadas hace menos primero. */
  notesSort: NotesSort;
  /** Ancho del árbol de notas, en px. */
  notesSidebarWidth: number;
  /** El árbol de notas a la vista (se puede ocultar para escribir a lo ancho). */
  notesSidebar: boolean;
  /** Notas fijadas arriba del árbol (rutas relativas, con `/`). */
  notesPinned: string[];
  /** Columnas de la vista Tablero, en orden. */
  boardColumns: BoardColumn[];
  /** Ya se agregó una vez la columna Lab a los tableros de antes (si después se quita, no vuelve). */
  boardLabAdded: boolean;
  /** Integración DPA: token bearer de BCM del analista (vacío = sin conectar). */
  dpaToken: string;
  /** Los tickets de DPA aparecen como fuente en el Tablero. */
  dpaOnBoard: boolean;
  /** Cada cuántos minutos se vuelven a pedir los tickets (0 = solo a mano). */
  dpaRefresh: number;
  /** Cuadrantes del grafo de notas: sus nombres y dónde quedó cada nota que se movió a mano. */
  notesGraph: NotesGraphLayout;
  /** Vista Chat: nombres que el usuario les puso a las conversaciones (id → nombre). */
  chatTitles: Record<string, string>;
  /** Conversaciones fijadas arriba de la lista (ids, la más reciente primero). */
  chatPinned: string[];
  /** Conversaciones archivadas: no salen en la lista salvo que se pidan. */
  chatArchived: string[];
  /** Grupos de conversaciones que armó el usuario, en orden. */
  chatGroups: ChatGroup[];
  /** Grupo de cada conversación que está en uno (id de conversación → id de grupo). */
  chatGroupOf: Record<string, string>;
};

/** Un grupo de conversaciones de la vista Chat. */
export type ChatGroup = { id: string; name: string; collapsed: boolean };

export type NotesSort = "name" | "modified";

/**
 * El grafo dividido en cuatro cuadrantes con nombre (arriba a la izquierda, arriba a la derecha,
 * abajo a la izquierda, abajo a la derecha). Solo ordena a la vista: no toca las notas.
 */
export type NotesGraphLayout = {
  /** Bóveda a la que corresponden `pins` (si se cambia de bóveda, no se usan). */
  vault: string | null;
  /** Se ven las zonas y las notas quedan donde se soltaron. */
  zones: boolean;
  /** Cuántas zonas hay (en cuadrícula: 2 y 3 en columnas, 4 de 2×2, 6 de 3×2, 9 de 3×3). */
  count: ZoneCount;
  /** Nombre de cada zona, hasta `MAX_ZONES` (`""` = el de siempre: «Zona 1»…). */
  names: string[];
  /** Color de cada zona: índice de la paleta del grafo (`--graph-cat-N`), o `null` sin color. */
  colors: ZoneColor[];
  /** Nota (ruta relativa, con `/`) → posición en el grafo donde se soltó. */
  pins: Record<string, [number, number]>;
  /** Dónde quedó la vista del grafo (centro y zoom), para volver igual al abrir la app. */
  view: GraphView | null;
  /** La pestaña del grafo estaba abierta. */
  tab: boolean;
};

export type GraphView = { x: number; y: number; zoom: number };

export type ZoneColor = number | null;
export type ZoneCount = 2 | 3 | 4 | 6 | 9;
export const MAX_ZONES = 9;
const ZONE_COUNT_VALUES: readonly ZoneCount[] = [2, 3, 4, 6, 9];
/** Colores que se pueden elegir para un cuadrante (los de la paleta del grafo). */
export const ZONE_COLORS = 8;
export const MAX_GRAPH_PINS = 2000;
export const MAX_ZONE_NAME = 40;

/** Ancho del árbol de notas que se puede elegir arrastrando su borde. */
export const NOTES_SIDEBAR = { min: 180, max: 480, normal: 260 } as const;

/** Notas fijadas como mucho. */
export const MAX_PINNED_NOTES = 20;

/** Pestañas de notas que se recuerdan como mucho. */
export const MAX_NOTE_TABS = 30;

/** Zooms que se pueden elegir para "Zoom mínimo para terminal en vivo". */
export const LIVE_ZOOMS = [25, 40, 50, 60, 75] as const;

export type CursorStyle = "block" | "bar" | "underline";

export type MarkdownView = "code" | "preview";

/** Tamaños de letra del editor de archivos (zoom con Mod+ y Mod−). */
export const EDITOR_FONT = { min: 9, max: 24, normal: 13 } as const;

export const TERMINAL_LIMITS = {
  fontSize: { min: 10, max: 20 },
  scrollback: { min: 1000, max: 20000, step: 1000 },
  liveTerminals: { min: 2, max: 16 },
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  v: 1,
  language: "es",
  startView: "chat",
  lastView: "chat",
  notify: true,
  sound: false,
  checkUpdates: true,
  lastVersion: null,
  notifiedUpdate: null,
  welcomed: false,
  theme: DEFAULT_THEME,
  mode: "dark",
  accent: "electric",
  customThemes: [],
  profiles: [...BUILTIN_PROFILES],
  defaultProfile: "claude",
  shell: "system",
  terminalFontSize: 13,
  cursorStyle: "bar",
  scrollback: 5000,
  copyOnSelect: false,
  // Apagada de fábrica: se prende en Ajustes › Terminal.
  explorerRoot: null,
  projects: [],
  activeProject: null,
  legacyCanvasMoved: false,
  editorFontSize: EDITOR_FONT.normal,
  editorWrap: true,
  markdownView: "code",
  liveTerminals: 8,
  liveMinZoom: 50,
  canvasSnap: true,
  minimap: true,
  showUsage: true,
  canvasDim: 30,
  canvasBlur: 0,
  canvasDots: false,
  shortcuts: {},
  notesVault: null,
  notesTabs: [],
  notesActive: null,
  notesSort: "name",
  notesSidebarWidth: NOTES_SIDEBAR.normal,
  notesSidebar: true,
  notesPinned: [],
  chatTitles: {},
  chatPinned: [],
  chatArchived: [],
  chatGroups: [],
  chatGroupOf: {},
  boardColumns: [...DEFAULT_BOARD_COLUMNS],
  boardLabAdded: true,
  dpaToken: "",
  dpaOnBoard: true,
  dpaRefresh: 5,
  notesGraph: {
    vault: null,
    zones: false,
    count: 4,
    names: Array.from({ length: MAX_ZONES }, () => ""),
    colors: Array.from({ length: MAX_ZONES }, () => null),
    pins: {},
    view: null,
    tab: false,
  },
};

/** Cada cuánto se pueden actualizar los tickets de DPA, en minutos (0 = solo a mano). */
export const DPA_REFRESH_MINUTES = [5, 15, 60, 0] as const;
/** Largo máximo del token de DPA (los de TeamDesk tienen 32 caracteres). */
export const MAX_DPA_TOKEN = 200;

const clampInt = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

/** Un número dentro de `min..max`, redondeado al `step` más cercano. */
const clampStep = (
  value: unknown,
  { min, max, step }: { min: number; max: number; step: number },
  fallback: number,
) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value / step) * step))
    : fallback;

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Lee los ajustes guardados; lo que falte o no se entienda queda con su valor por defecto. */
export function parseSettings(document: string): AppSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(document);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const data = raw as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    v: 1,
    language: pick(data.language, ["es", "en"], d.language),
    startView: pick(data.startView, [...MAIN_VIEWS, "last"], d.startView),
    lastView: pick(data.lastView, MAIN_VIEWS, d.lastView),
    notify: bool(data.notify, d.notify),
    sound: bool(data.sound, d.sound),
    checkUpdates: bool(data.checkUpdates, d.checkUpdates),
    lastVersion: shortString(data.lastVersion, 64),
    notifiedUpdate: shortString(data.notifiedUpdate, 64),
    // Sin la clave, los ajustes son de antes de la bienvenida: quien ya usaba Lenz no la ve.
    welcomed: bool(data.welcomed, true),
    theme: typeof data.theme === "string" ? data.theme : d.theme,
    mode: pick(data.mode, ["dark", "light", "system"], d.mode),
    accent:
      typeof data.accent === "string" &&
      (/^#[0-9a-f]{6}$/i.test(data.accent) || ACCENTS.some((a) => a.id === data.accent))
        ? data.accent
        : d.accent,
    customThemes: Array.isArray(data.customThemes)
      ? data.customThemes
          .map((x) => parseTheme(x))
          .filter((x): x is ThemeDef => x !== null)
          .slice(0, MAX_CUSTOM_THEMES)
      : [],
    profiles: Array.isArray(data.profiles)
      ? uniqueById(
          data.profiles.map(parseProfile).filter((x): x is AgentProfile => x !== null),
        ).slice(0, MAX_PROFILES)
      : d.profiles,
    defaultProfile:
      // El perfil de Gemini CLI pasó a ser el de Antigravity (ver `parseProfile`).
      data.defaultProfile === "gemini"
        ? "antigravity"
        : typeof data.defaultProfile === "string"
          ? data.defaultProfile
          : d.defaultProfile,
    shell: pick(data.shell, SHELL_IDS, d.shell),
    terminalFontSize: clampInt(
      data.terminalFontSize,
      TERMINAL_LIMITS.fontSize.min,
      TERMINAL_LIMITS.fontSize.max,
      d.terminalFontSize,
    ),
    cursorStyle: pick(data.cursorStyle, ["block", "bar", "underline"], d.cursorStyle),
    scrollback: clampInt(
      data.scrollback,
      TERMINAL_LIMITS.scrollback.min,
      TERMINAL_LIMITS.scrollback.max,
      d.scrollback,
    ),
    copyOnSelect: bool(data.copyOnSelect, d.copyOnSelect),
    explorerRoot:
      typeof data.explorerRoot === "string" && data.explorerRoot.length <= 4096
        ? data.explorerRoot
        : d.explorerRoot,
    ...parseProjects(data),
    legacyCanvasMoved: bool(data.legacyCanvasMoved, d.legacyCanvasMoved),
    editorFontSize: clampInt(
      data.editorFontSize,
      EDITOR_FONT.min,
      EDITOR_FONT.max,
      d.editorFontSize,
    ),
    editorWrap: bool(data.editorWrap, d.editorWrap),
    // "split" (la vista dividida que ya no existe) vuelve al valor por defecto.
    markdownView: pick(data.markdownView, ["code", "preview"], d.markdownView),
    liveTerminals: clampInt(
      data.liveTerminals,
      TERMINAL_LIMITS.liveTerminals.min,
      TERMINAL_LIMITS.liveTerminals.max,
      d.liveTerminals,
    ),
    liveMinZoom: LIVE_ZOOMS.includes(data.liveMinZoom as (typeof LIVE_ZOOMS)[number])
      ? (data.liveMinZoom as number)
      : d.liveMinZoom,
    canvasSnap: bool(data.canvasSnap, d.canvasSnap),
    minimap: bool(data.minimap, d.minimap),
    showUsage: bool(data.showUsage, d.showUsage),
    canvasDim: clampStep(data.canvasDim, BACKGROUND_LIMITS.dim, d.canvasDim),
    canvasBlur: clampStep(data.canvasBlur, BACKGROUND_LIMITS.blur, d.canvasBlur),
    canvasDots: bool(data.canvasDots, d.canvasDots),
    shortcuts: parseShortcuts(data.shortcuts),
    boardColumns: withLab(parseBoardColumns(data.boardColumns), data),
    boardLabAdded: true,
    dpaToken:
      typeof data.dpaToken === "string" && data.dpaToken.length <= MAX_DPA_TOKEN
        ? data.dpaToken.trim()
        : d.dpaToken,
    dpaOnBoard: bool(data.dpaOnBoard, d.dpaOnBoard),
    dpaRefresh: DPA_REFRESH_MINUTES.includes(
      data.dpaRefresh as (typeof DPA_REFRESH_MINUTES)[number],
    )
      ? (data.dpaRefresh as number)
      : d.dpaRefresh,
    ...parseNotes(data),
    ...parseChats(data),
  };
}

/**
 * Los tableros guardados antes de que Lab viniera de fábrica la reciben una vez, primera. Si el
 * usuario la quita después, `boardLabAdded` evita que vuelva.
 */
function withLab(columns: BoardColumn[], data: Record<string, unknown>): BoardColumn[] {
  if (data.boardLabAdded === true || !Array.isArray(data.boardColumns)) return columns;
  if (columns.some((c) => c.icon === "lab" || c.id === "lab")) return columns;
  if (columns.length >= MAX_BOARD_COLUMNS) return columns;
  return [{ id: "lab", name: "", icon: "lab" }, ...columns];
}

/** Columnas guardadas: con id, sin repetir y entre 1 y `MAX_BOARD_COLUMNS`. */
function parseBoardColumns(value: unknown): BoardColumn[] {
  if (!Array.isArray(value)) return [...DEFAULT_BOARD_COLUMNS];
  const seen = new Set<string>();
  const columns = value
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
    .map((c) => ({
      id: typeof c.id === "string" ? c.id.slice(0, 40) : "",
      name: typeof c.name === "string" ? c.name.slice(0, MAX_COLUMN_NAME) : "",
      ...(BOARD_ICONS.includes(c.icon as BoardIconId) ? { icon: c.icon as BoardIconId } : {}),
    }))
    .filter((c) => c.id && !seen.has(c.id) && seen.add(c.id))
    .slice(0, MAX_BOARD_COLUMNS);
  return columns.length > 0 ? columns : [...DEFAULT_BOARD_COLUMNS];
}

/** Conversaciones fijadas y archivadas como mucho; nombres como mucho (y su largo). */
const MAX_CHAT_IDS = 500;
const MAX_CHAT_TITLE = 120;
const MAX_CHAT_GROUPS = 50;

/** Lo de la vista Chat: nombres, fijadas y archivadas. */
function parseChats(
  data: Record<string, unknown>,
): Pick<AppSettings, "chatTitles" | "chatPinned" | "chatArchived" | "chatGroups" | "chatGroupOf"> {
  const ids = (value: unknown) =>
    Array.isArray(value)
      ? [
          ...new Set(value.filter((x): x is string => typeof x === "string" && x.length <= 80)),
        ].slice(0, MAX_CHAT_IDS)
      : [];
  const titles: Record<string, string> = {};
  if (data.chatTitles && typeof data.chatTitles === "object") {
    for (const [id, title] of Object.entries(data.chatTitles as Record<string, unknown>)) {
      if (typeof title !== "string" || !title.trim() || id.length > 80) continue;
      titles[id] = title.trim().slice(0, MAX_CHAT_TITLE);
      if (Object.keys(titles).length >= MAX_CHAT_IDS) break;
    }
  }
  const groups: ChatGroup[] = [];
  for (const raw of Array.isArray(data.chatGroups) ? data.chatGroups : []) {
    if (!raw || typeof raw !== "object") continue;
    const g = raw as Record<string, unknown>;
    if (typeof g.id !== "string" || !g.id || g.id.length > 40) continue;
    if (typeof g.name !== "string" || groups.some((x) => x.id === g.id)) continue;
    groups.push({
      id: g.id,
      name: g.name.slice(0, MAX_CHAT_TITLE),
      collapsed: g.collapsed === true,
    });
    if (groups.length >= MAX_CHAT_GROUPS) break;
  }
  const groupOf: Record<string, string> = {};
  if (data.chatGroupOf && typeof data.chatGroupOf === "object") {
    for (const [id, group] of Object.entries(data.chatGroupOf as Record<string, unknown>)) {
      if (typeof group !== "string" || id.length > 80 || !groups.some((g) => g.id === group))
        continue;
      groupOf[id] = group;
    }
  }
  return {
    chatTitles: titles,
    chatPinned: ids(data.chatPinned),
    chatArchived: ids(data.chatArchived),
    chatGroups: groups,
    chatGroupOf: groupOf,
  };
}

const shortString = (value: unknown, max = 4096): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= max ? value : null;

/** La bóveda y las pestañas de notas abiertas (rutas relativas, sin repetir). */
function parseNotes(
  data: Record<string, unknown>,
): Pick<
  AppSettings,
  | "notesVault"
  | "notesTabs"
  | "notesActive"
  | "notesSort"
  | "notesSidebarWidth"
  | "notesSidebar"
  | "notesPinned"
  | "notesGraph"
> {
  const paths = (value: unknown, max: number) =>
    Array.isArray(value)
      ? [...new Set(value.map((x) => shortString(x)).filter((x) => x !== null))].slice(0, max)
      : [];
  const tabs = paths(data.notesTabs, MAX_NOTE_TABS);
  const active = shortString(data.notesActive);
  const d = DEFAULT_SETTINGS;
  return {
    notesVault: shortString(data.notesVault),
    notesTabs: tabs,
    notesActive: active && tabs.includes(active) ? active : (tabs[0] ?? null),
    notesSort: pick(data.notesSort, ["name", "modified"], d.notesSort),
    notesSidebarWidth: clampInt(
      data.notesSidebarWidth,
      NOTES_SIDEBAR.min,
      NOTES_SIDEBAR.max,
      d.notesSidebarWidth,
    ),
    notesSidebar: bool(data.notesSidebar, d.notesSidebar),
    notesPinned: paths(data.notesPinned, MAX_PINNED_NOTES),
    notesGraph: parseGraphLayout(data.notesGraph),
  };
}

function parseGraphLayout(value: unknown): NotesGraphLayout {
  const d = DEFAULT_SETTINGS.notesGraph;
  if (!value || typeof value !== "object")
    return { ...d, names: [...d.names], colors: [...d.colors], pins: {} };
  const data = value as Record<string, unknown>;
  const rawNames = Array.isArray(data.names) ? data.names : [];
  const name = (i: number) => {
    const n = rawNames[i];
    return typeof n === "string" ? n.trim().slice(0, MAX_ZONE_NAME) : "";
  };
  const rawColors = Array.isArray(data.colors) ? data.colors : [];
  const color = (i: number): ZoneColor => {
    const c = rawColors[i];
    return Number.isInteger(c) && (c as number) >= 0 && (c as number) < ZONE_COLORS
      ? (c as number)
      : null;
  };
  const pins: Record<string, [number, number]> = {};
  const coord = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(-1e5, Math.min(1e5, v)) : null;
  if (data.pins && typeof data.pins === "object") {
    for (const [path, at] of Object.entries(data.pins as Record<string, unknown>).slice(
      0,
      MAX_GRAPH_PINS,
    )) {
      if (!shortString(path) || !Array.isArray(at)) continue;
      const x = coord(at[0]);
      const y = coord(at[1]);
      if (x !== null && y !== null) pins[path] = [x, y];
    }
  }
  return {
    vault: shortString(data.vault),
    zones: bool(data.zones, d.zones),
    count: ZONE_COUNT_VALUES.includes(data.count as ZoneCount)
      ? (data.count as ZoneCount)
      : d.count,
    names: Array.from({ length: MAX_ZONES }, (_, i) => name(i)),
    colors: Array.from({ length: MAX_ZONES }, (_, i) => color(i)),
    pins,
    view: parseView(data.view),
    tab: bool(data.tab, d.tab),
  };
}

function parseView(value: unknown): GraphView | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);
  const x = num(v.x);
  const y = num(v.y);
  const zoom = num(v.zoom);
  if (x === null || y === null || zoom === null) return null;
  return {
    x: Math.max(-1e5, Math.min(1e5, x)),
    y: Math.max(-1e5, Math.min(1e5, y)),
    zoom: Math.max(0.15, Math.min(4, zoom)),
  };
}

/**
 * Proyectos guardados. Los ajustes de antes de los proyectos tenían una sola carpeta
 * (`explorerRoot`): se convierte en el primer proyecto.
 */
function parseProjects(data: Record<string, unknown>): {
  projects: Project[];
  activeProject: string | null;
} {
  let projects = Array.isArray(data.projects)
    ? uniqueById(data.projects.map(parseProject).filter((x): x is Project => x !== null)).slice(
        0,
        MAX_PROJECTS,
      )
    : [];
  if (!Array.isArray(data.projects) && typeof data.explorerRoot === "string" && data.explorerRoot) {
    projects = [newProject(data.explorerRoot, [], "p-1")];
  }
  const wanted = typeof data.activeProject === "string" ? data.activeProject : null;
  const activeProject = projects.some((p) => p.id === wanted) ? wanted : (projects[0]?.id ?? null);
  return { projects, activeProject };
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((x) => !seen.has(x.id) && seen.add(x.id));
}

export const serializeSettings = (settings: AppSettings): string => JSON.stringify(settings);

/** La vista con la que se entra al espacio de trabajo. */
export const resolveStartView = (settings: AppSettings): MainView =>
  settings.startView === "last" ? settings.lastView : settings.startView;
