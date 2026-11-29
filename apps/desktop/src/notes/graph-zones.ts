import { t as messages } from "@/i18n/i18n";
import type { ZoneColor, ZoneCount } from "@/settings/persistence";
import { useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";

/**
 * Zonas del grafo de notas: una cuadrícula centrada en el origen del grafo, con nombre y color
 * (se eligen en Ajustes › Notas). Las celdas de los bordes siguen hasta el infinito, así una nota
 * siempre cae en alguna. Cada nota soltada en una zona lleva `zona: <nombre>` en su frontmatter.
 */

/** Cantidades que se pueden elegir. */
export const ZONE_COUNTS: readonly ZoneCount[] = [2, 3, 4, 6, 9];

/** Ancho y alto de una celda, en unidades del grafo. */
export const ZONE_SIZE = 340;

/** Columnas y filas de la cuadrícula: 2 y 3 en columnas, 4 de 2×2, 6 de 3×2 y 9 de 3×3. */
export function gridOf(count: ZoneCount): [number, number] {
  if (count === 2) return [2, 1];
  if (count === 3) return [3, 1];
  if (count === 4) return [2, 2];
  if (count === 6) return [3, 2];
  return [3, 3];
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Zona en la que cae un punto del grafo (por filas, de arriba a la izquierda). */
export function zoneAt(count: ZoneCount, x: number, y: number) {
  const [cols, rows] = gridOf(count);
  const col = clamp(Math.floor(x / ZONE_SIZE + cols / 2), 0, cols - 1);
  const row = clamp(Math.floor(y / ZONE_SIZE + rows / 2), 0, rows - 1);
  return row * cols + col;
}

/** Centro de una zona, en unidades del grafo. */
export function zoneCenter(count: ZoneCount, i: number): [number, number] {
  const [cols, rows] = gridOf(count);
  return [
    ((i % cols) + 0.5 - cols / 2) * ZONE_SIZE,
    (Math.floor(i / cols) + 0.5 - rows / 2) * ZONE_SIZE,
  ];
}

/** Bordes internos de la cuadrícula: dónde van las líneas verticales y horizontales. */
export function zoneLines(count: ZoneCount) {
  const [cols, rows] = gridOf(count);
  const cut = (n: number) => Array.from({ length: n - 1 }, (_, k) => (k + 1 - n / 2) * ZONE_SIZE);
  return { xs: cut(cols), ys: cut(rows) };
}

const layout = () => useSettingsStore.getState().settings.notesGraph;

/** Nombre visible de la zona: el que le puso el usuario, o «Zona N». Es lo que va en `zona:`. */
export const zoneLabel = (i: number) => layout().names[i] || messages().notes.graph.zone(i + 1);

/** Zona cuyo nombre coincide con la etiqueta `zona:` de una nota (sin mayúsculas), o -1. */
export function zoneOfTag(tag: string | undefined) {
  if (!tag) return -1;
  const wanted = tag.trim().toLowerCase();
  for (let i = 0; i < layout().count; i += 1) if (zoneLabel(i).toLowerCase() === wanted) return i;
  return -1;
}

/** Cambia el nombre de una zona; las notas que la tenían en `zona:` pasan al nombre nuevo. */
export function renameZone(i: number, name: string) {
  const graph = layout();
  const names = [...graph.names];
  names[i] = name.trim();
  if (names[i] === graph.names[i]) return;
  const before = zoneLabel(i).toLowerCase();
  useSettingsStore.getState().update({ notesGraph: { ...graph, names } });
  const after = zoneLabel(i);
  const store = useNotesStore.getState();
  for (const [path, tag] of Object.entries(store.zones))
    if (tag.toLowerCase() === before) void store.setNoteZone(path, after);
}

export function setZoneColor(i: number, color: ZoneColor) {
  const graph = layout();
  const colors = [...graph.colors];
  colors[i] = color;
  useSettingsStore.getState().update({ notesGraph: { ...graph, colors } });
}

/**
 * Cambia cuántas zonas hay. Las notas que se queden fuera (etiquetadas con una zona que ya no
 * existe) pierden la etiqueta y se sueltan: las demás se reubican en su zona.
 */
export function setZoneCount(count: ZoneCount) {
  const graph = layout();
  if (count === graph.count) return;
  const gone = new Set<string>();
  for (let i = count; i < graph.count; i += 1) gone.add(zoneLabel(i).toLowerCase());
  const store = useNotesStore.getState();
  const dropped = Object.entries(store.zones)
    .filter(([, tag]) => gone.has(tag.toLowerCase()))
    .map(([path]) => path);
  // Al cambiar la cuadrícula, las posiciones guardadas ya no corresponden: se vuelven a ubicar
  // por su etiqueta `zona:`.
  useSettingsStore.getState().update({ notesGraph: { ...graph, count, pins: {} } });
  for (const path of dropped) void store.setNoteZone(path, null);
}
