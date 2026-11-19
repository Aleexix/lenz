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
 * Posición donde insertar una pestaña arrastrada, según el puntero `x` y los bordes de las
 * pestañas (`[izquierda, derecha]` de cada una, en orden).
 */
export function insertIndex(x: number, tabs: [number, number][]): number {
  const at = tabs.findIndex(([left, right]) => x < (left + right) / 2);
  return at === -1 ? tabs.length : at;
}
