/**
 * Dónde va cada logo de la bienvenida sin proyectos: una grilla que cubre toda la pantalla, sin
 * las celdas del centro (ahí va el texto), con cada logo corrido un poco dentro de su celda para
 * que no se note la grilla pero tampoco queden huecos grandes.
 */

export type Spot = {
  /** Centro del logo, en % del ancho y del alto de la pantalla. */
  x: number;
  y: number;
  /** Lado del logo, en px. */
  size: number;
};

export const COLS = 6;
export const ROWS = 5;

/** Celdas que tapa el texto: las dos columnas del medio en las tres filas del medio. */
const isCenter = (col: number, row: number) => col >= 2 && col <= 3 && row >= 1 && row <= 3;

/** Número fijo entre 0 y 1 para cada celda: el desorden es siempre el mismo. */
function noise(col: number, row: number, salt: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Las celdas libres en orden de lectura (arriba a la izquierda primero), con su corrimiento y su
 * tamaño. Los logos más cerca de los bordes son un poco más grandes. Con `count` menor que las
 * celdas libres, se dejan vacías las más cercanas al texto (así no queda un hueco en un borde).
 */
export function agentSpots(count = Number.POSITIVE_INFINITY): Spot[] {
  const spots: Spot[] = [];
  const cellW = 100 / COLS;
  const cellH = 100 / ROWS;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (isCenter(col, row)) continue;
      const x = (col + 0.5) * cellW + (noise(col, row, 1) - 0.5) * cellW * 0.45;
      const y = (row + 0.5) * cellH + (noise(col, row, 2) - 0.5) * cellH * 0.45;
      const edge = Math.min(col, COLS - 1 - col, row, ROWS - 1 - row) === 0;
      const size = Math.round((edge ? 52 : 44) + noise(col, row, 3) * 12);
      spots.push({ x, y, size });
    }
  }
  if (spots.length <= count) return spots;
  const fromCenter = (s: Spot) => Math.hypot(s.x - 50, (s.y - 50) * 0.6);
  const drop = new Set(
    [...spots].sort((a, b) => fromCenter(a) - fromCenter(b)).slice(0, spots.length - count),
  );
  return spots.filter((s) => !drop.has(s));
}
