import type { ContentKind } from "./types";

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
};

/** Marco de los grupos alrededor de sus nodos (múltiplos de SNAP: el marco queda en la grilla). */
export const SQUAD_PAD = 40;
export const SQUAD_TOP = 60;
export const SQUAD_MIN_WIDTH = 320;
export const SQUAD_COLORS = ["#5b9bff", "#4fd1a1", "#f5b94a", "#c792ff", "#ff8fa3", "#7fe0f0"];

/** Posición de la celda `index` en la grilla temporal (fase 2: layout persistido). */
export const gridPosition = (index: number) => ({
  x: (index % GRID_COLUMNS) * (TERMINAL_NODE_WIDTH + GRID_GAP),
  y: Math.floor(index / GRID_COLUMNS) * (TERMINAL_NODE_HEIGHT + GRID_GAP),
});

export const snap = (value: number) => Math.round(value / SNAP) * SNAP;
