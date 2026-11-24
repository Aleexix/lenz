/**
 * Temas y acentos de Apariencia. Un tema trae una paleta oscura, una clara o las dos;
 * `apply-appearance.ts` la vuelca sobre los tokens de `styles.css` en tiempo de ejecución.
 */

/** Colores de una paleta, de la capa más baja a la más alta. */
export type Palette = {
  /** Barras y fondo más profundo (`navy-975`). */
  rail: string;
  /** Fondo de la app (`navy-950`). */
  bg: string;
  /** Tarjetas, nodos, menús (`navy-900`). */
  surface: string;
  /** Hover y bordes fuertes (`navy-800`). */
  raised: string;
  /** Texto (`ice`). */
  text: string;
};

export type PaletteMode = "dark" | "light";
export type ThemeMode = PaletteMode | "system";

export type ThemeDef = {
  id: string;
  name: string;
  /** Id de `ACCENTS` o un color `#rrggbb`. */
  accent: string;
  dark?: Palette;
  light?: Palette;
  /** Importado por el usuario (se puede quitar). */
  custom?: boolean;
};

/** Colores de acento que se pueden elegir. `soft` es la versión clara para fondos oscuros. */
export const ACCENTS = [
  { id: "electric", color: "#2f6bf0", soft: "#5b9bff" },
  { id: "mint", color: "#13805b", soft: "#4fd1a1" },
  { id: "amber", color: "#a5620c", soft: "#f5b94a" },
  { id: "violet", color: "#6a4ae0", soft: "#9b85ff" },
  { id: "orange", color: "#ff6307", soft: "#ff8f4d" },
  { id: "ruby", color: "#d42a48", soft: "#ff8597" },
] as const;

export const BUILTIN_THEMES: readonly ThemeDef[] = [
  {
    // Casi monocromo, con un susurro del azul de la marca (OKLCH, tono 265°): el color queda
    // solo para lo que significa algo (la acción principal, el foco y el estado de los agentes).
    id: "grafito",
    name: "Grafito",
    accent: "electric",
    dark: {
      rail: "#07080a",
      bg: "#0c0d0f",
      surface: "#131416",
      raised: "#212326",
      text: "#f4f5f6",
    },
    light: {
      rail: "#eff0f3",
      bg: "#f9fafb",
      surface: "#ffffff",
      raised: "#dcdee2",
      text: "#151619",
    },
  },
  {
    id: "lenz",
    name: "Lenz",
    accent: "electric",
    dark: {
      rail: "#050b22",
      bg: "#070e2b",
      surface: "#0d1a45",
      raised: "#1a2f6e",
      text: "#eef3fd",
    },
    light: {
      rail: "#dde6f8",
      bg: "#eef3fd",
      surface: "#ffffff",
      raised: "#c9d7f2",
      text: "#070e2b",
    },
  },
  {
    id: "belltech",
    name: "Belltech",
    accent: "orange",
    dark: {
      rail: "#141414",
      bg: "#1c1c1c",
      surface: "#2b2b2b",
      raised: "#424242",
      text: "#f4f4f4",
    },
    light: {
      rail: "#e6e6e6",
      bg: "#f4f4f4",
      surface: "#ffffff",
      raised: "#d6d6d6",
      text: "#1c1c1c",
    },
  },
  {
    // Rojo vino: capas oscuras con un tinte cálido apenas visible, para que el acento rubí
    // destaque sin que la pantalla entera se vea roja (y sin confundirse con los errores).
    id: "ruby",
    name: "Rubí",
    accent: "ruby",
    dark: {
      rail: "#12060a",
      bg: "#190a0e",
      surface: "#261117",
      raised: "#3f1b25",
      text: "#fbeef0",
    },
    light: {
      rail: "#f6e3e6",
      bg: "#fdf3f4",
      surface: "#ffffff",
      raised: "#efd0d6",
      text: "#2a0a12",
    },
  },
];

export const DEFAULT_THEME = "grafito";

/** Máximo de temas importados. */
export const MAX_CUSTOM_THEMES = 12;

const HEX = /^#[0-9a-f]{6}$/i;

const hexToRgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** Mezcla dos colores `#rrggbb`: `amount` 0 deja `a`, 1 deja `b`. */
export function mix(a: string, b: string, amount: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return `#${ca
    .map((v, i) => Math.round(v + ((cb[i] ?? v) - v) * amount))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Color fuerte (botones) y suave (bordes, íconos, texto de acento) para el modo dado. */
export function accentColors(accent: string, mode: PaletteMode): { strong: string; soft: string } {
  const known = ACCENTS.find((a) => a.id === accent);
  const strong = known?.color ?? (HEX.test(accent) ? accent : ACCENTS[0].color);
  if (mode === "light") return { strong, soft: mix(strong, "#000000", 0.12) };
  return { strong, soft: known?.soft ?? mix(strong, "#ffffff", 0.3) };
}

/** Paleta del tema para el modo pedido; si el tema no la trae, usa la que tenga. */
export const paletteFor = (theme: ThemeDef, mode: PaletteMode): Palette =>
  (mode === "dark" ? (theme.dark ?? theme.light) : (theme.light ?? theme.dark)) as Palette;

export const themeModes = (theme: ThemeDef): PaletteMode[] =>
  (["dark", "light"] as const).filter((m) => theme[m]);

function parsePalette(raw: unknown): Palette | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as Record<string, unknown>;
  const color = (key: string) => (typeof p[key] === "string" && HEX.test(p[key]) ? p[key] : null);
  const rail = color("rail");
  const bg = color("bg");
  const surface = color("surface");
  const text = color("text");
  if (!rail || !bg || !surface || !text) return undefined;
  return { rail, bg, surface, text, raised: color("raised") ?? mix(surface, text, 0.14) };
}

/**
 * Lee un tema (de un archivo importado o de los ajustes guardados).
 * Formato: `{ name, accent?, dark?: Palette, light?: Palette }` con al menos una paleta;
 * los colores van en `#rrggbb` y `raised` es opcional.
 */
export function parseTheme(raw: unknown, id?: string): ThemeDef | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 40) : "";
  const dark = parsePalette(data.dark);
  const light = parsePalette(data.light);
  if (!name || (!dark && !light)) return null;
  const accent =
    typeof data.accent === "string" &&
    (HEX.test(data.accent) || ACCENTS.some((a) => a.id === data.accent))
      ? data.accent
      : ACCENTS[0].id;
  const themeId =
    id ?? (typeof data.id === "string" && data.id.startsWith("custom-") ? data.id : null);
  if (!themeId) return null;
  return { id: themeId, name, accent, dark, light, custom: true };
}

/** Todos los temas: los de Lenz y los importados. */
export const allThemes = (custom: readonly ThemeDef[]): ThemeDef[] => [
  ...BUILTIN_THEMES,
  ...custom,
];
