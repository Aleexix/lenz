import { type ContentKind, isSquad, type LenzNode } from "./types";

/** Medidas del lienzo compartidas por los nodos y el store. */
export const TERMINAL_NODE_WIDTH = 640;
export const TERMINAL_NODE_HEIGHT = 400;
/** Lo más chico que se puede dejar una terminal al cambiarle el tamaño. */
export const TERMINAL_MIN_WIDTH = 360;
export const TERMINAL_MIN_HEIGHT = 220;
export const TASK_NODE_WIDTH = 300;
export const NOTE_NODE_WIDTH = 280;
export const TIMER_NODE_WIDTH = 380;
export const METRICS_NODE_WIDTH = 720;
export const METRICS_NODE_HEIGHT = 600;
/** Lo mínimo para que el panel de métricas se lea (más chico, una sola columna). */
export const METRICS_MIN = { minWidth: 380, minHeight: 300 };
/** El navegador nace con la proporción de su ventana (1280 × 800) más sus barras. */
export const BROWSER_NODE_WIDTH = 720;
export const BROWSER_NODE_HEIGHT = 560;
export const BROWSER_MIN = { minWidth: 420, minHeight: 300 };
const GRID_GAP = 40;
const GRID_COLUMNS = 2;
export const SNAP = 20;

/**
 * Columnas y filas con que nace el PTY de una terminal del lienzo: un poco menos de lo que cabe
 * en el nodo, así al montarse la vista solo crece. Si naciera más grande y después se achicara,
 * lo que la shell pintó al arrancar (ConPTY repinta la pantalla entera) quedaría empujado al
 * scrollback como líneas vacías y se podría subir con la rueda sin que haya nada.
 */
export const TERMINAL_NODE_GRID = {
  // Contenido: ancho menos el padding; alto menos la barra de título y el padding.
  // Celdas generosas (Geist Mono 13 px mide ~7.8 × 16 px): la cuenta queda por debajo.
  cols: Math.floor((TERMINAL_NODE_WIDTH - 16) / 8.5),
  rows: Math.floor((TERMINAL_NODE_HEIGHT - 40 - 16) / 18),
};

/** Separación horizontal entre un nodo y el que se crea desde su "+". */
export const NEXT_NODE_GAP = 120;

/** Ancho fijo y alto aproximado (antes de medir) de cada tipo de nodo. */
export const NODE_SIZE: Record<ContentKind, { width: number; height: number }> = {
  terminal: { width: TERMINAL_NODE_WIDTH, height: TERMINAL_NODE_HEIGHT },
  task: { width: TASK_NODE_WIDTH, height: 190 },
  note: { width: NOTE_NODE_WIDTH, height: 150 },
  timer: { width: TIMER_NODE_WIDTH, height: 230 },
  metrics: { width: METRICS_NODE_WIDTH, height: METRICS_NODE_HEIGHT },
  browser: { width: BROWSER_NODE_WIDTH, height: BROWSER_NODE_HEIGHT },
};

/** Marco de los grupos alrededor de sus nodos (múltiplos de SNAP: el marco queda en la grilla). */
export const SQUAD_PAD = 40;
export const SQUAD_TOP = 60;
export const SQUAD_MIN_WIDTH = 320;
/** Alto de un grupo plegado: solo su barra con el nombre. */
export const SQUAD_COLLAPSED_HEIGHT = 46;

/** Ancho de un grupo plegado: lo justo para su nombre y el número de nodos. */
export function collapsedSquadWidth(title: string): number {
  return Math.ceil(Math.max(170, COLLAPSED_CHROME + titleWidth(title)));
}

/** Lo que ocupa la barra plegada además del nombre: márgenes, punto, número de nodos y flecha. */
const COLLAPSED_CHROME = 150;

let measure: CanvasRenderingContext2D | null | undefined;
/** Ancho del nombre con la letra de la barra (Geist 13 px semibold); sin canvas, una estimación. */
function titleWidth(title: string): number {
  if (measure === undefined) {
    try {
      measure =
        typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    } catch {
      measure = null;
    }
  }
  if (!measure) return title.length * 8;
  measure.font = '600 13px "Geist Variable", ui-sans-serif, system-ui, sans-serif';
  return measure.measureText(title).width;
}

/** Ids de los nodos que esconden los grupos plegados. */
export function collapsedMembers(nodes: readonly LenzNode[]): Set<string> {
  const ids = new Set<string>();
  for (const n of nodes) {
    if (isSquad(n) && n.data.collapsed) for (const id of n.data.members) ids.add(id);
  }
  return ids;
}
export const SQUAD_COLORS = ["#5b9bff", "#4fd1a1", "#f5b94a", "#c792ff", "#ff8fa3", "#7fe0f0"];

/** Posición de la celda `index` en la grilla temporal (fase 2: layout persistido). */
export const gridPosition = (index: number) => ({
  x: (index % GRID_COLUMNS) * (TERMINAL_NODE_WIDTH + GRID_GAP),
  y: Math.floor(index / GRID_COLUMNS) * (TERMINAL_NODE_HEIGHT + GRID_GAP),
});

export const snap = (value: number) => Math.round(value / SNAP) * SNAP;
