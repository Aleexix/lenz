import { pathKey } from "@/explorer/git-index";
import { baseName } from "@/explorer/paths";

/**
 * Proyectos de la vista Terminal: carpetas abiertas a la vez, cada una con su explorador y sus
 * terminales (como Orca). Se guardan en los ajustes del daemon; el ícono y el color los elige el
 * usuario.
 */

/** Ícono de un proyecto: sus iniciales o un símbolo de `PROJECT_SYMBOLS`. */
export type ProjectIcon = { kind: "initials" } | { kind: "symbol"; name: ProjectSymbol };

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

/** Símbolos disponibles (trazos de 20×20, se dibujan en `ProjectAvatar`). */
export const PROJECT_SYMBOLS = {
  code: "M7 6l-4 4 4 4M13 6l4 4-4 4",
  terminal: "M4 6l3.5 3L4 12M10 13.5h6",
  rocket:
    "M10 2.5c3 1.5 4.5 4.5 4.5 7.5l-2 2.5h-5l-2-2.5c0-3 1.5-6 4.5-7.5zM8 15l-1 2.5M12 15l1 2.5M10 7.5v.5",
  globe:
    "M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15zM2.5 10h15M10 2.5c2 2.2 3 4.7 3 7.5s-1 5.3-3 7.5c-2-2.2-3-4.7-3-7.5s1-5.3 3-7.5z",
  server: "M3.5 3.5h13v5h-13zM3.5 11.5h13v5h-13zM6.5 6h.01M6.5 14h.01",
  database:
    "M4 5c0-1.4 2.7-2.5 6-2.5s6 1.1 6 2.5-2.7 2.5-6 2.5S4 6.4 4 5zM4 5v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V5M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5",
  phone: "M6 2.5h8v15H6zM9 15h2",
  palette:
    "M10 2.5a7.5 7.5 0 0 0 0 15c1 0 1.5-.7 1.5-1.5s-.5-1-.5-1.8.7-1.2 1.5-1.2H15a2.5 2.5 0 0 0 2.5-2.5c0-4.4-3.4-8-7.5-8zM6.5 9.5h.01M8.5 6h.01M12 5.5h.01",
  book: "M4 3.5h5a2 2 0 0 1 2 2v11a1.5 1.5 0 0 0-1.5-1.5H4zM16 3.5h-5M16 3.5v11.5h-5.5",
  bolt: "M11 2.5L4.5 11H10l-1 6.5L15.5 9H10z",
  leaf: "M4 16c0-7 4-11.5 12-12.5-.5 8-5 12.5-12 12.5zM4 16l6-6",
  cube: "M10 2.5l6.5 3.75v7.5L10 17.5l-6.5-3.75v-7.5zM10 10l6.5-3.75M10 10v7.5M10 10L3.5 6.25",
  bot: "M5 7.5h10v8H5zM10 7.5V4.5M7.5 11h.01M12.5 11h.01M8 13.5h4M10 4.5h.01",
  flask:
    "M8 2.5h4M8.5 2.5v5L4 15.5a1.3 1.3 0 0 0 1.2 2h9.6a1.3 1.3 0 0 0 1.2-2L11.5 7.5v-5M6 12.5h8",
  star: "M10 2.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z",
  heart: "M10 16.5S3 12.3 3 7.5A3.5 3.5 0 0 1 10 6a3.5 3.5 0 0 1 7 1.5c0 4.8-7 9-7 9z",
  game: "M6 7.5h8a3.5 3.5 0 0 1 3.5 3.5v1A2.5 2.5 0 0 1 13 13.8L12 12.5H8l-1 1.3A2.5 2.5 0 0 1 2.5 12v-1A3.5 3.5 0 0 1 6 7.5zM6.5 9.5v2.5M5.25 10.75h2.5M13 10h.01M14.5 11.5h.01",
  briefcase: "M3 6.5h14v10H3zM7.5 6.5v-2h5v2M3 11h14",
  shark: "M2.5 12.5c3-5 7.5-7.5 11-7.5l-1.5 3c2 .5 4 1.8 5.5 4.5-4 1.5-10 1.5-15 0zM13 10h.01",
  wrench:
    "M14.5 3a4 4 0 0 0-4.6 5.4L3.5 14.8a1.5 1.5 0 0 0 2.1 2.1L12 10.5A4 4 0 0 0 17 5.5l-2.3 2.3-2-2L15 3.5z",
} as const;

export type ProjectSymbol = keyof typeof PROJECT_SYMBOLS;

const isSymbol = (name: unknown): name is ProjectSymbol =>
  typeof name === "string" && Object.hasOwn(PROJECT_SYMBOLS, name);

/** Hasta dos letras del nombre: `belltech-api` → `BA`, `Lenz` → `L`. */
export function initials(name: string): string {
  const words = name.split(/[\s\-_.]+/).filter(Boolean);
  const letters =
    words.length > 1 ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}` : (words[0]?.[0] ?? "?");
  return letters.toUpperCase();
}

/** Un proyecto nuevo para `path`, con el primer color de la paleta que nadie use. */
export function newProject(path: string, existing: Project[], id: string): Project {
  const used = new Set(existing.map((p) => p.color));
  const color =
    PROJECT_COLORS.find((c) => !used.has(c)) ??
    PROJECT_COLORS[existing.length % PROJECT_COLORS.length] ??
    PROJECT_COLORS[0];
  return { id, path, name: baseName(path), color, icon: { kind: "initials" } };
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

function parseIcon(raw: unknown): ProjectIcon {
  if (raw && typeof raw === "object") {
    const d = raw as Record<string, unknown>;
    if (d.kind === "symbol" && isSymbol(d.name)) return { kind: "symbol", name: d.name };
  }
  return { kind: "initials" };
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
