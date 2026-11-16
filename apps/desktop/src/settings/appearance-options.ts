/** Colores de acento que se pueden elegir en Apariencia. */
export const ACCENTS = [
  { id: "electric", label: "Eléctrico", color: "#2f6bf0" },
  { id: "mint", label: "Menta", color: "#13805b" },
  { id: "amber", label: "Ámbar", color: "#a5620c" },
  { id: "violet", label: "Violeta", color: "#6a4ae0" },
  { id: "orange", label: "Naranja", color: "#ff6307" },
] as const;

export type AccentId = (typeof ACCENTS)[number]["id"];

export type ThemeMode = "dark" | "light" | "system";

/** Temas completos: paleta de la app y acento que traen por defecto. */
export const THEMES = [
  {
    id: "lenz",
    name: "Lenz",
    mode: "dark",
    accent: "electric",
    colors: { bg: "#070e2b", rail: "#050b22", surface: "#0d1a45", text: "#eef3fd" },
  },
  {
    id: "belltech",
    name: "Belltech",
    mode: "dark",
    accent: "orange",
    colors: { bg: "#1c1c1c", rail: "#141414", surface: "#333333", text: "#f4f4f4" },
  },
] as const satisfies readonly {
  id: string;
  name: string;
  mode: Exclude<ThemeMode, "system">;
  accent: AccentId;
  colors: { bg: string; rail: string; surface: string; text: string };
}[];

export type ThemeId = (typeof THEMES)[number]["id"];
