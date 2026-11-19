/** Nombre de cada pestaña y dónde cae una pestaña arrastrada. */

/** Nombre para mostrar: el título, o "Terminal N" (en el idioma de `untitled`) si no tiene. */
export function tabLabel(
  title: string,
  index: number,
  untitled: (n: number) => string = (n) => `Terminal ${n}`,
): string {
  return title.trim() || untitled(index + 1);
}

/**
 * Título que puso el programa (secuencia OSC 0/2), listo para la pestaña: sin el ícono o el
 * cargando que algunos le ponen delante (Claude Code: `✳ nombre`). `null` si no sirve como
 * nombre: vacío, o una ruta (ConPTY pone la del ejecutable de la shell al arrancar).
 */
export function programTitle(raw: string | undefined): string | null {
  const title = (raw ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  if (!title || /[\\/]/.test(title) || /\.exe$/i.test(title)) return null;
  return title;
}

/** Nombre de una sesión: el que le puso el usuario; si no, el del programa; si no, el inicial. */
export function sessionTitle(
  session: { title: string; renamed?: boolean },
  fromProgram: string | undefined,
): string {
  if (session.renamed) return session.title;
  return programTitle(fromProgram) ?? session.title;
}

/**
 * Posición donde insertar una pestaña arrastrada, según el puntero `x` y los bordes de las
 * pestañas (`[izquierda, derecha]` de cada una, en orden).
 */
export function insertIndex(x: number, tabs: [number, number][]): number {
  const at = tabs.findIndex(([left, right]) => x < (left + right) / 2);
  return at === -1 ? tabs.length : at;
}
