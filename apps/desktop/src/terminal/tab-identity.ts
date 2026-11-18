/**
 * Identidad visual de cada sesión: un color fijo (sale del id, así no cambia al reordenar) y su
 * número de posición. Sirve para distinguir pestañas con el mismo nombre (o sin nombre) y para
 * ver cuál se está arrastrando.
 */

/** Clases de Tailwind (completas, para que Tailwind las incluya). */
const COLORS = [
  { dot: "bg-sky-400", text: "text-sky-300", ring: "ring-sky-400/60" },
  { dot: "bg-violet-400", text: "text-violet-300", ring: "ring-violet-400/60" },
  { dot: "bg-emerald-400", text: "text-emerald-300", ring: "ring-emerald-400/60" },
  { dot: "bg-amber-400", text: "text-amber-300", ring: "ring-amber-400/60" },
  { dot: "bg-pink-400", text: "text-pink-300", ring: "ring-pink-400/60" },
  { dot: "bg-cyan-400", text: "text-cyan-300", ring: "ring-cyan-400/60" },
  { dot: "bg-lime-400", text: "text-lime-300", ring: "ring-lime-400/60" },
  { dot: "bg-orange-400", text: "text-orange-300", ring: "ring-orange-400/60" },
] as const;

export type TabColor = (typeof COLORS)[number];

/** Color estable de una sesión. */
export function tabColor(sessionId: string): TabColor {
  let hash = 0;
  for (const ch of sessionId) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return COLORS[hash % COLORS.length] ?? COLORS[0];
}

/** Nombre para mostrar: el título, o "Terminal N" (en el idioma de `untitled`) si no tiene. */
export function tabLabel(
  title: string,
  index: number,
  untitled: (n: number) => string = (n) => `Terminal ${n}`,
): string {
  return title.trim() || untitled(index + 1);
}

/**
 * Posición donde insertar una pestaña arrastrada, según el puntero `x` y los bordes de las
 * pestañas (`[izquierda, derecha]` de cada una, en orden).
 */
export function insertIndex(x: number, tabs: [number, number][]): number {
  const at = tabs.findIndex(([left, right]) => x < (left + right) / 2);
  return at === -1 ? tabs.length : at;
}
