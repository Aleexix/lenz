/**
 * Simulación de fuerzas del grafo, liviana y sin dependencias:
 * - Repulsión entre nodos solo con los cercanos (una grilla de celdas de `RANGE`): cuesta lo
 *   proporcional a la cantidad de nodos, no a su cuadrado.
 * - Resortes en las aristas y una gravedad suave hacia el centro.
 * - `alpha` se enfría en cada paso; cuando llega a casi cero, la simulación se detiene y ya no
 *   gasta nada (el grafo solo se vuelve a dibujar al moverlo o pasar el mouse).
 */

/** Distancia hasta la que dos nodos se empujan. */
const RANGE = 120;
const REPULSION = 900;
const SPRING = 0.04;
const LINK_LENGTH = 70;
const GRAVITY = 0.012;
const DAMPING = 0.62;
const COOLING = 0.985;
/** Por debajo de esto la simulación se da por quieta. */
export const ALPHA_MIN = 0.008;

export class GraphSim {
  readonly x: Float32Array;
  readonly y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  /** Nodos sujetos (los que se arrastran con el mouse): la simulación no los mueve. */
  readonly fixed: Uint8Array;
  alpha = 1;
  private edges: [number, number][];

  constructor(count: number, edges: [number, number][], seed = 1) {
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.fixed = new Uint8Array(count);
    this.edges = edges;
    // Posiciones iniciales en espiral (deterministas: el mismo grafo arranca igual).
    let rand = seed;
    for (let i = 0; i < count; i += 1) {
      rand = (rand * 16807) % 2147483647;
      const angle = i * 2.399963 + (rand / 2147483647) * 0.3;
      const radius = 12 * Math.sqrt(i + 1);
      this.x[i] = Math.cos(angle) * radius;
      this.y[i] = Math.sin(angle) * radius;
    }
  }

  get count() {
    return this.x.length;
  }

  get running() {
    return this.alpha > ALPHA_MIN;
  }

  /** Vuelve a mover el grafo (p. ej. al arrastrar un nodo). */
  reheat(alpha = 0.35) {
    this.alpha = Math.max(this.alpha, alpha);
  }

  /** Copia posiciones de otra simulación por id (al cambiar el grafo no salta todo). */
  adopt(ids: string[], previous: Map<string, [number, number]>) {
    let kept = 0;
    ids.forEach((id, i) => {
      const at = previous.get(id);
      if (!at) return;
      this.x[i] = at[0];
      this.y[i] = at[1];
      kept += 1;
    });
    // Si casi todo ya tenía lugar, alcanza con un reacomodo suave.
    if (ids.length && kept / ids.length > 0.8) this.alpha = 0.3;
  }

  tick() {
    const n = this.count;
    const { x, y, vx, vy, fixed } = this;
    const a = this.alpha;

    // Repulsión con los vecinos de la grilla.
    const cells = new Map<number, number[]>();
    const key = (cx: number, cy: number) => cx * 73856093 + cy * 19349663;
    for (let i = 0; i < n; i += 1) {
      const k = key(Math.floor((x[i] ?? 0) / RANGE), Math.floor((y[i] ?? 0) / RANGE));
      const cell = cells.get(k);
      if (cell) cell.push(i);
      else cells.set(k, [i]);
    }
    for (let i = 0; i < n; i += 1) {
      const xi = x[i] ?? 0;
      const yi = y[i] ?? 0;
      const cx = Math.floor(xi / RANGE);
      const cy = Math.floor(yi / RANGE);
      let fx = 0;
      let fy = 0;
      for (let dx = -1; dx <= 1; dx += 1)
        for (let dy = -1; dy <= 1; dy += 1) {
          for (const j of cells.get(key(cx + dx, cy + dy)) ?? []) {
            if (j === i) continue;
            let ddx = xi - (x[j] ?? 0);
            let ddy = yi - (y[j] ?? 0);
            let d2 = ddx * ddx + ddy * ddy;
            if (d2 > RANGE * RANGE) continue;
            if (d2 < 0.01) {
              // Encimados: se separan hacia un lado cualquiera (pero fijo).
              ddx = ((i * 7 + j) % 5) - 2 || 1;
              ddy = ((i * 3 + j) % 5) - 2 || 1;
              d2 = ddx * ddx + ddy * ddy;
            }
            const f = REPULSION / d2;
            fx += ddx * f;
            fy += ddy * f;
          }
        }
      vx[i] = (vx[i] ?? 0) + fx * a;
      vy[i] = (vy[i] ?? 0) + fy * a;
    }

    // Resortes de las aristas.
    for (const [i, j] of this.edges) {
      const dx = (x[j] ?? 0) - (x[i] ?? 0);
      const dy = (y[j] ?? 0) - (y[i] ?? 0);
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d - LINK_LENGTH) / d) * SPRING * a;
      vx[i] = (vx[i] ?? 0) + dx * f;
      vy[i] = (vy[i] ?? 0) + dy * f;
      vx[j] = (vx[j] ?? 0) - dx * f;
      vy[j] = (vy[j] ?? 0) - dy * f;
    }

    // Gravedad al centro, fricción y paso.
    for (let i = 0; i < n; i += 1) {
      if (fixed[i]) {
        vx[i] = 0;
        vy[i] = 0;
        continue;
      }
      const nvx = ((vx[i] ?? 0) - (x[i] ?? 0) * GRAVITY * a) * DAMPING;
      const nvy = ((vy[i] ?? 0) - (y[i] ?? 0) * GRAVITY * a) * DAMPING;
      vx[i] = nvx;
      vy[i] = nvy;
      x[i] = (x[i] ?? 0) + nvx;
      y[i] = (y[i] ?? 0) + nvy;
    }
    this.alpha *= COOLING;
  }

  /** Corre hasta quedarse quieta (o `max` pasos): para `prefers-reduced-motion`. */
  settle(max = 400) {
    for (let i = 0; i < max && this.running; i += 1) this.tick();
    this.alpha = 0;
  }

  /** Rectángulo que ocupan los nodos: `[minX, minY, maxX, maxY]`. */
  bounds(): [number, number, number, number] {
    if (!this.count) return [-1, -1, 1, 1];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.count; i += 1) {
      const xi = this.x[i] ?? 0;
      const yi = this.y[i] ?? 0;
      if (xi < minX) minX = xi;
      if (yi < minY) minY = yi;
      if (xi > maxX) maxX = xi;
      if (yi > maxY) maxY = yi;
    }
    return [minX, minY, maxX, maxY];
  }
}
