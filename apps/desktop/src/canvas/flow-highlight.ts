import { createContext } from "react";
import type { FlowEdge } from "./types";

/** Nodos y conexiones del flujo del nodo seleccionado (lo que lo alimenta y lo que sigue). */
export type FlowHighlight = { active: boolean; nodes: Set<string>; edges: Set<string> };

export const NO_HIGHLIGHT: FlowHighlight = { active: false, nodes: new Set(), edges: new Set() };

/** Lo leen los nodos y las conexiones para atenuarse si no son parte del flujo. */
export const FlowHighlightContext = createContext<FlowHighlight>(NO_HIGHLIGHT);

/**
 * Recorre las conexiones desde `id`: hacia atrás (de dónde viene) y hacia adelante (a dónde
 * va), sin mezclar direcciones, así no se ilumina todo lo que toca a un vecino.
 */
export function flowOf(id: string, edges: FlowEdge[]): FlowHighlight {
  const nodes = new Set([id]);
  const lit = new Set<string>();
  const walk = (start: string, forward: boolean) => {
    const queue = [start];
    const seen = new Set([start]);
    while (queue.length > 0) {
      const current = queue.shift();
      for (const e of edges) {
        const from = forward ? e.source : e.target;
        const to = forward ? e.target : e.source;
        if (from !== current) continue;
        lit.add(e.id);
        nodes.add(to);
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
  };
  walk(id, true);
  walk(id, false);
  return { active: lit.size > 0, nodes, edges: lit };
}
