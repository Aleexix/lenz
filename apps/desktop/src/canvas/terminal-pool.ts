import { create } from "zustand";

/**
 * Pool de terminales en vivo del lienzo (ARQUITECTURA.md §7.2): solo las `limit` usadas más
 * recientemente tienen xterm y conexión con el daemon; el resto muestra una vista previa.
 * El proceso de todas sigue corriendo en el daemon.
 */
type PoolState = {
  /** Ids de nodos, del uso más viejo al más reciente. */
  order: string[];
  /** Marca la terminal como recién usada (entra al pool y saca a la más vieja si sobra). */
  touch: (id: string) => void;
  /** La saca del pool (se desmontó o se durmió). */
  release: (id: string) => void;
};

export const usePoolStore = create<PoolState>((set, get) => ({
  order: [],
  touch: (id) => {
    const { order } = get();
    if (order[order.length - 1] === id) return;
    set({ order: [...order.filter((x) => x !== id), id] });
  },
  release: (id) => {
    const { order } = get();
    if (order.includes(id)) set({ order: order.filter((x) => x !== id) });
  },
}));

/** `true` si la terminal está entre las `limit` más recientes del pool. */
export const inPool = (order: readonly string[], id: string, limit: number) => {
  const index = order.lastIndexOf(id);
  return index !== -1 && index >= order.length - limit;
};

/** Margen (en píxeles de pantalla) para no desmontar una terminal que apenas sale del borde. */
export const ON_SCREEN_MARGIN = 200;

/**
 * `true` si el rectángulo de un nodo (en coordenadas del lienzo) se ve, o casi, en el lienzo de
 * `width`×`height` píxeles con el transform `[x, y, zoom]` de React Flow.
 */
export function onScreen(
  rect: { x: number; y: number; width: number; height: number },
  [tx, ty, zoom]: readonly [number, number, number],
  width: number,
  height: number,
  margin = ON_SCREEN_MARGIN,
) {
  const left = rect.x * zoom + tx;
  const top = rect.y * zoom + ty;
  return (
    left + rect.width * zoom > -margin &&
    left < width + margin &&
    top + rect.height * zoom > -margin &&
    top < height + margin
  );
}
