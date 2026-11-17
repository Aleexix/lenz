import type { ITheme } from "@xterm/xterm";
import { terminalTheme } from "@/terminal/theme";
import {
  accentColors,
  allThemes,
  BUILTIN_THEMES,
  type Palette,
  type PaletteMode,
  paletteFor,
  type ThemeDef,
} from "./appearance-options";
import type { AppSettings } from "./persistence";

export type Appearance = {
  mode: PaletteMode;
  palette: Palette;
  /** Las terminales van siempre con la paleta oscura del tema (los agentes colorean para fondo oscuro). */
  terminal: Palette;
  accent: { strong: string; soft: string };
  /** Acento para fondo oscuro (cursor y selección de las terminales). */
  terminalAccent: string;
};

const systemDark = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export const findTheme = (settings: AppSettings): ThemeDef =>
  allThemes(settings.customThemes).find((x) => x.id === settings.theme) ??
  (BUILTIN_THEMES[0] as ThemeDef);

export function resolveAppearance(settings: AppSettings, dark = systemDark()): Appearance {
  const theme = findTheme(settings);
  const mode: PaletteMode = settings.mode === "system" ? (dark ? "dark" : "light") : settings.mode;
  return {
    mode,
    palette: paletteFor(theme, mode),
    terminal: paletteFor(theme, "dark"),
    accent: accentColors(settings.accent, mode),
    terminalAccent: accentColors(settings.accent, "dark").soft,
  };
}

/** Vuelca la apariencia sobre los tokens de `styles.css`: toda la app cambia sin recargar. */
export function applyAppearance(appearance: Appearance) {
  const { palette: p, terminal: term, accent, mode, terminalAccent } = appearance;
  const root = document.documentElement;
  const vars: Record<string, string> = {
    "--color-navy-975": p.rail,
    "--color-navy-950": p.bg,
    "--color-navy-900": p.surface,
    "--color-navy-800": p.raised,
    "--color-ice": p.text,
    "--color-electric-600": accent.strong,
    "--color-electric-400": accent.soft,
    // Zona de terminal: oscura aunque la app esté en modo claro (ver `.lenz-term`).
    "--term-rail": term.rail,
    "--term-bg": term.bg,
    "--term-surface": term.surface,
    "--term-raised": term.raised,
    "--term-text": term.text,
    "--term-accent": terminalAccent,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(appearance));
  } catch {
    // Sin almacenamiento solo se pierde el arranque sin parpadeo.
  }
}

const CACHE_KEY = "lenz.appearance";

/**
 * Aplica la última apariencia usada antes de pintar la app: los ajustes llegan del daemon
 * un momento después y así no se ve el tema por defecto mientras tanto.
 */
export function applyCachedAppearance() {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) applyAppearance(JSON.parse(cached) as Appearance);
  } catch {
    // Caché ausente o vieja: se queda el tema de styles.css hasta que lleguen los ajustes.
  }
}

/** Mantiene la apariencia al día con los ajustes y con el modo del sistema. Devuelve cómo apagarlo. */
export function syncAppearance(
  subscribe: (apply: () => void) => () => void,
  read: () => AppSettings,
) {
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => applyAppearance(resolveAppearance(read(), scheme.matches));
  apply();
  const unsubscribe = subscribe(apply);
  scheme.addEventListener("change", apply);
  return () => {
    unsubscribe();
    scheme.removeEventListener("change", apply);
  };
}

/** Tema de xterm con la paleta de terminal del tema elegido. */
export function xtermTheme(appearance: Appearance): ITheme {
  const { terminal: term, terminalAccent: accent } = appearance;
  return {
    ...terminalTheme,
    background: term.bg,
    foreground: term.text,
    cursor: accent,
    selectionBackground: `${accent}55`,
  };
}
