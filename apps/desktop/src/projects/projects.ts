import { pathKey } from "@/explorer/git-index";
import { baseName } from "@/explorer/paths";

/**
 * Proyectos de la vista Terminal: carpetas abiertas a la vez, cada una con su explorador y sus
 * terminales (como Orca). Se guardan en los ajustes del daemon; el ícono y el color los elige el
 * usuario.
 */

/**
 * Ícono de un proyecto:
 * - `ampollas`: patrón de puntos generado a partir del id (como las ampollas de Lorenzini del
 *   tiburón martillo); `seed` elige la variante.
 * - `dots`: el mismo patrón dibujado a mano (`DOT_COUNT` puntos de la mitad izquierda).
 * - `symbol`: un trazo de `PROJECT_SYMBOLS`.
 */
export type ProjectIcon =
  | { kind: "ampollas"; seed: number }
  | { kind: "dots"; bits: boolean[] }
  | { kind: "symbol"; name: ProjectSymbol };

export type Project = {
  id: string;
  /** Carpeta (ruta absoluta, como la devolvió el diálogo). */
  path: string;
  name: string;
  /** Color `#rrggbb` (normalmente de `PROJECT_COLORS`). */
  color: string;
  icon: ProjectIcon;
};

/** Paleta para elegir: se distinguen entre sí sobre el fondo oscuro. */
export const PROJECT_COLORS = [
  "#5b9bff",
  "#4fd1a1",
  "#f5b94a",
  "#ff8a65",
  "#ff6b9a",
  "#c4b5fd",
  "#38bdf8",
  "#a3e635",
  "#e2e8f0",
  "#f472b6",
] as const;

/**
 * Símbolos para elegir (íconos de Lucide, ver `project-symbols.tsx`). Los nombres se guardan en
 * los ajustes: no se renombran, solo se agregan.
 */
export const PROJECT_SYMBOLS = [
  "code",
  "terminal",
  "rocket",
  "globe",
  "server",
  "database",
  "phone",
  "palette",
  "book",
  "bolt",
  "leaf",
  "cube",
  "bot",
  "flask",
  "star",
  "heart",
  "game",
  "briefcase",
  "shark",
  "wrench",
  "waves",
  "cart",
  "cloud",
  "brain",
  "shield",
  "sparkles",
  "camera",
  "music",
] as const;

export type ProjectSymbol = (typeof PROJECT_SYMBOLS)[number];

const isSymbol = (name: unknown): name is ProjectSymbol =>
  typeof name === "string" && (PROJECT_SYMBOLS as readonly string[]).includes(name);

/** Un proyecto nuevo para `path`, con el primer color de la paleta que nadie use. */
export function newProject(path: string, existing: Project[], id: string): Project {
  const used = new Set(existing.map((p) => p.color));
  const color =
    PROJECT_COLORS.find((c) => !used.has(c)) ??
    PROJECT_COLORS[existing.length % PROJECT_COLORS.length] ??
    PROJECT_COLORS[0];
  return { id, path, name: baseName(path), color, icon: { kind: "ampollas", seed: 0 } };
}

/** Proyecto al que pertenece una carpeta: el de la ruta más larga que la contiene. */
export function projectForPath(projects: Project[], path: string): Project | null {
  const key = pathKey(path);
  let best: Project | null = null;
  for (const project of projects) {
    const root = pathKey(project.path);
    if (
      (key === root || key.startsWith(`${root}/`)) &&
      root.length > pathKey(best?.path ?? "").length
    ) {
      best = project;
    }
  }
  return best;
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Lee un ícono guardado. Lo que no se reconoce (incluidas las iniciales de antes) pasa a Ampollas. */
function parseIcon(raw: unknown): ProjectIcon {
  if (raw && typeof raw === "object") {
    const d = raw as Record<string, unknown>;
    if (d.kind === "symbol" && isSymbol(d.name)) return { kind: "symbol", name: d.name };
    if (d.kind === "dots" && Array.isArray(d.bits) && d.bits.length === DOT_COUNT) {
      return { kind: "dots", bits: d.bits.map((b) => b === true) };
    }
    if (d.kind === "ampollas" && Number.isInteger(d.seed) && (d.seed as number) >= 0) {
      return { kind: "ampollas", seed: Math.min(d.seed as number, 9999) };
    }
  }
  return { kind: "ampollas", seed: 0 };
}

// ---------------------------------------------------------------------------------------------
// Ampollas: cuadrícula de 5×5 puntos simétrica respecto de la columna central. Se guardan los 15
// de la mitad izquierda (columnas 0–2); las columnas 3 y 4 copian a la 1 y la 0.
// ---------------------------------------------------------------------------------------------

/** Lado de la cuadrícula y puntos que se guardan (5 filas × 3 columnas). */
export const DOT_GRID = 5;
export const DOT_COUNT = 15;

/** Índice del punto central (fila 2, columna 2), que va siempre encendido. */
const CENTER = 2 * 3 + 2;

/** FNV-1a de 32 bits: el mismo id y la misma variante dan siempre el mismo patrón. */
function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619);
  return h >>> 0;
}

/** Patrón de Ampollas del proyecto `id` en la variante `seed`; el punto central va siempre encendido. */
export function ampollaBits(id: string, seed: number): boolean[] {
  let h = hash(`${id}#${seed}`);
  const bits: boolean[] = [];
  for (let i = 0; i < DOT_COUNT; i++) {
    bits.push(i === CENTER ? true : (h & 1) === 1);
    h = (h >>> 1) | ((h & 1) << 31);
  }
  return bits;
}

/** Índice en `bits` del punto de la fila `row` y la columna `col` (0–4), con la simetría. */
export const dotIndex = (row: number, col: number) => row * 3 + (col > 2 ? 4 - col : col);

/** Los 15 puntos que dibuja el ícono de un proyecto (`null` si es un símbolo). */
export function iconBits(id: string, icon: ProjectIcon): boolean[] | null {
  if (icon.kind === "dots") return icon.bits;
  if (icon.kind === "ampollas") return ampollaBits(id, icon.seed);
  return null;
}

/** Lee un proyecto guardado; `null` si no sirve. */
export function parseProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const id = str(d.id, 64);
  const path = str(d.path, 4096);
  if (!id || !path) return null;
  return {
    id,
    path,
    name: str(d.name, 60).trim() || baseName(path),
    color: /^#[0-9a-f]{6}$/i.test(str(d.color, 7)) ? str(d.color, 7) : PROJECT_COLORS[0],
    icon: parseIcon(d.icon),
  };
}

export const MAX_PROJECTS = 24;
