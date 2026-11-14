import type { ContentKind } from "./types";

/** Medidas del lienzo compartidas por los nodos y el store. */
export const TERMINAL_NODE_WIDTH = 640;
export const TERMINAL_NODE_HEIGHT = 400;
export const TASK_NODE_WIDTH = 300;
export const NOTE_NODE_WIDTH = 280;
export const GRID_GAP = 40;
export const GRID_COLUMNS = 2;
export const SNAP = 20;

/** Separación horizontal entre un nodo y el que se crea desde su "+". */
export const NEXT_NODE_GAP = 120;

/** Ancho fijo y alto aproximado (antes de medir) de cada tipo de nodo. */
export const NODE_SIZE: Record<ContentKind, { width: number; height: number }> = {
  terminal: { width: TERMINAL_NODE_WIDTH, height: TERMINAL_NODE_HEIGHT },
  task: { width: TASK_NODE_WIDTH, height: 190 },
  note: { width: NOTE_NODE_WIDTH, height: 150 },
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
