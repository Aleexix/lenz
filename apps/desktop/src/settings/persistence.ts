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
type MainView = "terminal" | "canvas" | "notes";

const MAIN_VIEWS: readonly MainView[] = ["terminal", "canvas", "notes"];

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
  /** La mascota (tiburón martillo) en la vista Terminal. */
  mascot: boolean;
  /** Esquina de abajo donde flota la mascota. */
  mascotCorner: MascotCorner;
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
};

export type NotesSort = "name" | "modified";

/** Ancho del árbol de notas que se puede elegir arrastrando su borde. */
export const NOTES_SIDEBAR = { min: 180, max: 480, normal: 260 } as const;

/** Notas fijadas como mucho. */
export const MAX_PINNED_NOTES = 20;

/** Pestañas de notas que se recuerdan como mucho. */
export const MAX_NOTE_TABS = 30;

/** Zooms que se pueden elegir para "Zoom mínimo para terminal en vivo". */
export const LIVE_ZOOMS = [25, 40, 50, 60, 75] as const;

export type CursorStyle = "block" | "bar" | "underline";

export type MascotCorner = "left" | "right";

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
  startView: "terminal",
  lastView: "terminal",
  notify: true,
  sound: false,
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
  mascot: true,
  mascotCorner: "right",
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
};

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
      typeof data.defaultProfile === "string" ? data.defaultProfile : d.defaultProfile,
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
    mascot: bool(data.mascot, d.mascot),
    mascotCorner: pick(data.mascotCorner, ["left", "right"], d.mascotCorner),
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
    ...parseNotes(data),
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
