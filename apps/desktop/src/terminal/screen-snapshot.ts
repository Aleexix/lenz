import type { IBufferCell, ITheme, Terminal } from "@xterm/xterm";

/** Un tramo de texto con el mismo estilo. Sin `fg`/`bg` usa los colores por defecto. */
export type ScreenRun = {
  text: string;
  fg?: string;
  bg?: string;
  bold?: true;
  dim?: true;
  italic?: true;
  underline?: true;
};

/** Pantalla visible de una terminal, con colores: una lista de tramos por línea. */
export type ScreenSnapshot = ScreenRun[][];

/** Los 16 colores ANSI por defecto de xterm.js (los mismos que ve la terminal en vivo). */
const ANSI_DEFAULTS = [
  "#2e3436",
  "#cc0000",
  "#4e9a06",
  "#c4a000",
  "#3465a4",
  "#75507b",
  "#06989a",
  "#d3d7cf",
  "#555753",
  "#ef2929",
  "#8ae234",
  "#fce94f",
  "#729fcf",
  "#ad7fa8",
  "#34e2e2",
  "#eeeeec",
];
const ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

const hex = (n: number) => n.toString(16).padStart(2, "0");

/** Paleta de 256 colores: los 16 del tema, el cubo de 6×6×6 y la escala de grises. */
export function palette256(theme: ITheme = {}): string[] {
  const colors = ANSI_KEYS.map((key, i) => theme[key] ?? ANSI_DEFAULTS[i] ?? "#000000");
  const steps = [0, 95, 135, 175, 215, 255];
  for (let i = 0; i < 216; i++) {
    const r = steps[Math.floor(i / 36)] ?? 0;
    const g = steps[Math.floor(i / 6) % 6] ?? 0;
    const b = steps[i % 6] ?? 0;
    colors.push(`#${hex(r)}${hex(g)}${hex(b)}`);
  }
  for (let i = 0; i < 24; i++) {
    const v = 8 + i * 10;
    colors.push(`#${hex(v)}${hex(v)}${hex(v)}`);
  }
  return colors;
}

function cellColor(cell: IBufferCell, layer: "fg" | "bg", colors: string[]): string | undefined {
  const fg = layer === "fg";
  if (fg ? cell.isFgDefault() : cell.isBgDefault()) return undefined;
  let value = fg ? cell.getFgColor() : cell.getBgColor();
  if (fg ? cell.isFgRGB() : cell.isBgRGB()) return `#${value.toString(16).padStart(6, "0")}`;
  // Como xterm: el texto en negrita con uno de los 8 colores básicos usa su versión brillante.
  if (fg && cell.isBold() && value < 8) value += 8;
  return colors[value];
}

/** Captura la pantalla visible de `term`, con sus colores y estilos. */
export function screenSnapshot(term: Terminal): ScreenSnapshot {
  const theme = term.options.theme ?? {};
  const colors = palette256(theme);
  const buffer = term.buffer.active;
  let cell: IBufferCell | undefined;
  const lines: ScreenSnapshot = [];

  for (let row = 0; row < term.rows; row++) {
    const line = buffer.getLine(buffer.viewportY + row);
    const runs: ScreenRun[] = [];
    for (let x = 0; line && x < term.cols; x++) {
      cell = line.getCell(x, cell);
      if (!cell || cell.getWidth() === 0) continue;
      let fg = cellColor(cell, "fg", colors);
      let bg = cellColor(cell, "bg", colors);
      if (cell.isInverse()) {
        [fg, bg] = [bg ?? theme.background, fg ?? theme.foreground];
      }
      const run: ScreenRun = { text: cell.getChars() || " " };
      if (fg) run.fg = fg;
      if (bg) run.bg = bg;
      if (cell.isBold()) run.bold = true;
      if (cell.isDim()) run.dim = true;
      if (cell.isItalic()) run.italic = true;
      if (cell.isUnderline()) run.underline = true;
      const last = runs[runs.length - 1];
      if (last && sameStyle(last, run)) last.text += run.text;
      else runs.push(run);
    }
    // Espacios finales sin fondo: no se ven.
    const last = runs[runs.length - 1];
    if (last && !last.bg) {
      last.text = last.text.trimEnd();
      if (!last.text) runs.pop();
    }
    lines.push(runs);
  }
  while (lines.length > 0 && lines[lines.length - 1]?.length === 0) lines.pop();
  return lines;
}

function sameStyle(a: ScreenRun, b: ScreenRun): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline
  );
}
