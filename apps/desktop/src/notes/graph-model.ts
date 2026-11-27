import type { NoteLink } from "@/lib/ipc";
import { isAttachment, type LinkResolver } from "./note-links";
import { noteTitle } from "./note-paths";

/**
 * Datos del grafo de notas (fase 3): cada nota es un nodo y cada enlace resuelto, una arista.
 * Sale del mismo índice de enlaces que usan el autocompletado y los renombres: no lee nada más.
 */

export type GraphNode = {
  /** Ruta de la nota, o `?nombre` para una que se enlaza pero todavía no existe. */
  id: string;
  label: string;
  /** Primera carpeta de la ruta (`""` en la raíz): da el color. */
  group: string;
  /** Enlaces que tiene, entrantes y salientes, sin repetir. */
  degree: number;
  /** Se enlaza pero no existe. */
  ghost: boolean;
};

export type Graph = {
  nodes: GraphNode[];
  /** Aristas como pares de índices de `nodes`, sin repetir ni dirección. */
  edges: [number, number][];
};

export type GraphOptions = {
  /** Solo la vecindad de esta nota (grafo local), hasta `depth` saltos. */
  focus?: string | null;
  depth?: number;
  /** Notas sin ningún enlace. */
  orphans?: boolean;
  /** Notas enlazadas que todavía no existen. */
  ghosts?: boolean;
};

const groupOf = (path: string) => {
  const slash = path.indexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
};

export function buildGraph(
  links: Record<string, NoteLink[]>,
  resolver: LinkResolver,
  options: GraphOptions = {},
): Graph {
  const { focus = null, depth = 1, orphans = true, ghosts = false } = options;
  const neighbors = new Map<string, Set<string>>();
  const neighborsOf = (id: string) => {
    const known = neighbors.get(id);
    if (known) return known;
    const created = new Set<string>();
    neighbors.set(id, created);
    return created;
  };
  const link = (a: string, b: string) => {
    if (a === b) return;
    neighborsOf(a).add(b);
    neighborsOf(b).add(a);
  };
  const ghostLabels = new Map<string, string>();
  for (const [source, list] of Object.entries(links)) {
    if (!resolver.has(source)) continue;
    for (const l of list) {
      if (isAttachment(l.target)) continue;
      const target = resolver.resolve(l, source);
      if (target) link(source, target);
      else if (ghosts && !l.markdown) {
        const id = `?${l.target.toLowerCase()}`;
        ghostLabels.set(id, ghostLabels.get(id) ?? l.target);
        link(source, id);
      }
    }
  }

  let ids: string[];
  if (focus) {
    // Recorrido a lo ancho desde la nota, hasta `depth` saltos.
    const seen = new Set([focus]);
    let frontier = [focus];
    for (let d = 0; d < depth; d += 1) {
      const next: string[] = [];
      for (const id of frontier)
        for (const n of neighbors.get(id) ?? [])
          if (!seen.has(n)) {
            seen.add(n);
            next.push(n);
          }
      frontier = next;
    }
    ids = [...seen];
  } else {
    ids = [...resolver.notes];
    if (!orphans) ids = ids.filter((id) => neighbors.has(id));
    for (const id of ghostLabels.keys()) ids.push(id);
  }

  const index = new Map(ids.map((id, i) => [id, i]));
  const nodes: GraphNode[] = ids.map((id) => {
    const ghost = id.startsWith("?");
    return {
      id,
      label: ghost ? (ghostLabels.get(id) ?? id.slice(1)) : noteTitle(id),
      group: ghost ? "?" : groupOf(id),
      degree: [...(neighbors.get(id) ?? [])].filter((n) => index.has(n)).length,
      ghost,
    };
  });
  const edges: [number, number][] = [];
  for (const [a, set] of neighbors) {
    const ia = index.get(a);
    if (ia === undefined) continue;
    for (const b of set) {
      const ib = index.get(b);
      if (ib !== undefined && ia < ib) edges.push([ia, ib]);
    }
  }
  return { nodes, edges };
}
