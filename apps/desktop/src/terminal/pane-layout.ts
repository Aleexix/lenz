/**
 * Vista dividida: un árbol binario de paneles. Cada hoja muestra una sesión; cada división
 * reparte su espacio entre dos hijos, en fila (lado a lado) o en columna (arriba/abajo).
 *
 * Las terminales nunca se mueven en el DOM (eso las reiniciaría): la vista calcula un
 * rectángulo por hoja con `paneRects` y posiciona cada terminal ahí.
 */

export type PaneNode =
  | { kind: "leaf"; sessionId: string }
  | { kind: "split"; dir: "row" | "col"; ratio: number; a: PaneNode; b: PaneNode };

/** Dónde se suelta una pestaña sobre un panel. `center` reemplaza la sesión de ese panel. */
export type DropZone = "left" | "right" | "top" | "bottom" | "center";

/** Rectángulo en fracciones (0–1) del área de terminales. */
export type Rect = { x: number; y: number; w: number; h: number };

/** Ruta de una división dentro del árbol: `a`/`b` por cada nivel. */
export type SplitPath = ("a" | "b")[];

export const MAX_PANES = 4;
const MIN_RATIO = 0.15;

export const leaf = (sessionId: string): PaneNode => ({ kind: "leaf", sessionId });

export function leaves(node: PaneNode): string[] {
  return node.kind === "leaf" ? [node.sessionId] : [...leaves(node.a), ...leaves(node.b)];
}

/**
 * Suelta `dragged` sobre el panel de `target`. Si `dragged` ya estaba en otro panel, se mueve.
 * Devuelve el mismo árbol si no se puede (el mismo panel, o ya hay 4 paneles).
 */
export function dropOnPane(
  tree: PaneNode,
  target: string,
  dragged: string,
  zone: DropZone,
): PaneNode {
  if (target === dragged) return tree;
  const present = leaves(tree).includes(dragged);
  if (zone === "center") {
    // Intercambia: el panel destino muestra `dragged`; si venía de otro panel, ese muestra `target`.
    return mapLeaves(tree, (id) =>
      id === target ? dragged : present && id === dragged ? target : id,
    );
  }
  if (!present && leaves(tree).length >= MAX_PANES) return tree;
  const base = present ? (removePane(tree, dragged) ?? tree) : tree;
  if (!leaves(base).includes(target)) return tree;
  const dir = zone === "left" || zone === "right" ? "row" : "col";
  const first = zone === "left" || zone === "top";
  return replaceLeaf(base, target, (old) => ({
    kind: "split",
    dir,
    ratio: 0.5,
    a: first ? leaf(dragged) : old,
    b: first ? old : leaf(dragged),
  }));
}

/** Quita el panel de una sesión; su hermano ocupa el lugar. `null` si era el único. */
export function removePane(tree: PaneNode, sessionId: string): PaneNode | null {
  if (tree.kind === "leaf") return tree.sessionId === sessionId ? null : tree;
  const a = removePane(tree.a, sessionId);
  const b = removePane(tree.b, sessionId);
  if (!a) return b;
  if (!b) return a;
  return a === tree.a && b === tree.b ? tree : { ...tree, a, b };
}

/** Cambia la sesión que muestra un panel (`from` → `to`). */
export function replaceSession(tree: PaneNode, from: string, to: string): PaneNode {
  return mapLeaves(tree, (id) => (id === from ? to : id));
}

/** Rectángulo de cada panel. */
export function paneRects(
  tree: PaneNode,
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 },
): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const walk = (node: PaneNode, r: Rect) => {
    if (node.kind === "leaf") {
      out.set(node.sessionId, r);
      return;
    }
    const [ra, rb] = splitRect(r, node.dir, node.ratio);
    walk(node.a, ra);
    walk(node.b, rb);
  };
  walk(tree, rect);
  return out;
}

/** Separadores arrastrables: uno por división, con el rectángulo que reparte. */
export function splitters(
  tree: PaneNode,
): { path: SplitPath; dir: "row" | "col"; ratio: number; rect: Rect }[] {
  const out: { path: SplitPath; dir: "row" | "col"; ratio: number; rect: Rect }[] = [];
  const walk = (node: PaneNode, r: Rect, path: SplitPath) => {
    if (node.kind === "leaf") return;
    out.push({ path, dir: node.dir, ratio: node.ratio, rect: r });
    const [ra, rb] = splitRect(r, node.dir, node.ratio);
    walk(node.a, ra, [...path, "a"]);
    walk(node.b, rb, [...path, "b"]);
  };
  walk(tree, { x: 0, y: 0, w: 1, h: 1 }, []);
  return out;
}

/** Nueva proporción para la división de `path`, acotada para que ningún panel desaparezca. */
export function setRatio(tree: PaneNode, path: SplitPath, ratio: number): PaneNode {
  const clamped = Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio));
  if (tree.kind === "leaf") return tree;
  const [step, ...rest] = path;
  if (!step) return { ...tree, ratio: clamped };
  return { ...tree, [step]: setRatio(tree[step], rest, clamped) };
}

/** Zona de un panel según dónde está el puntero (`fx`, `fy` en 0–1 dentro del panel). */
export function zoneAt(fx: number, fy: number): DropZone {
  const edge = 0.28;
  const distances: [DropZone, number][] = [
    ["left", fx],
    ["right", 1 - fx],
    ["top", fy],
    ["bottom", 1 - fy],
  ];
  const [zone, distance] = distances.reduce((best, d) => (d[1] < best[1] ? d : best));
  return distance < edge ? zone : "center";
}

/** Área que ocuparía la pestaña soltada en `zone` (para resaltarla). */
export function zoneRect(r: Rect, zone: DropZone): Rect {
  switch (zone) {
    case "left":
      return { ...r, w: r.w / 2 };
    case "right":
      return { ...r, x: r.x + r.w / 2, w: r.w / 2 };
    case "top":
      return { ...r, h: r.h / 2 };
    case "bottom":
      return { ...r, y: r.y + r.h / 2, h: r.h / 2 };
    default:
      return r;
  }
}

function splitRect(r: Rect, dir: "row" | "col", ratio: number): [Rect, Rect] {
  return dir === "row"
    ? [
        { ...r, w: r.w * ratio },
        { ...r, x: r.x + r.w * ratio, w: r.w * (1 - ratio) },
      ]
    : [
        { ...r, h: r.h * ratio },
        { ...r, y: r.y + r.h * ratio, h: r.h * (1 - ratio) },
      ];
}

function mapLeaves(node: PaneNode, f: (id: string) => string): PaneNode {
  if (node.kind === "leaf") {
    const id = f(node.sessionId);
    return id === node.sessionId ? node : leaf(id);
  }
  return { ...node, a: mapLeaves(node.a, f), b: mapLeaves(node.b, f) };
}

function replaceLeaf(node: PaneNode, id: string, f: (old: PaneNode) => PaneNode): PaneNode {
  if (node.kind === "leaf") return node.sessionId === id ? f(node) : node;
  return { ...node, a: replaceLeaf(node.a, id, f), b: replaceLeaf(node.b, id, f) };
}
