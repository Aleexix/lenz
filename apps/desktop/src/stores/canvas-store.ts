import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
  type Viewport,
  type XYPosition,
} from "@xyflow/react";
import { create } from "zustand";
import {
  gridPosition,
  NEXT_NODE_GAP,
  NODE_SIZE,
  SQUAD_COLORS,
  SQUAD_MIN_WIDTH,
  SQUAD_PAD,
  SQUAD_TOP,
  snap,
} from "@/canvas/layout";
import { parseCanvas, serializeCanvas } from "@/canvas/persistence";
import {
  type ContentKind,
  type ContentNode,
  emptyTask,
  type FlowEdge,
  isContent,
  isSquad,
  type LenzNode,
  type SquadNodeType,
  type TerminalNodeType,
} from "@/canvas/types";
import { t } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec, loadCanvas, type SessionInfo, saveCanvas } from "@/lib/ipc";
import { useSessionsStore } from "./sessions-store";

/** Cómo se engancha un nodo nuevo al resto: después de otro, o en medio de una conexión. */
export type NodeLink = { from?: string; insertOn?: string };

/** Nodos que se están arrastrando y el grupo sobre el que caerían. */
type DragPreview = { ids: string[]; target: string | null };

type Toast = { id: number; text: string };

/** Dónde va el nodo que se elija en el menú rápido. */
export type MenuPlace =
  /** Centrado en un punto del lienzo (doble clic, dock). */
  | { kind: "point"; x: number; y: number }
  /** A la derecha de un nodo, conectado a él (el "+" de su salida). */
  | { kind: "after"; nodeId: string }
  /** Donde se soltó una conexión que no llegó a ningún nodo. */
  | { kind: "drop"; x: number; y: number; from: string }
  /** En medio de una conexión, partiéndola en dos. */
  | { kind: "insert"; x: number; y: number; edgeId: string };

type Menu = { clientX: number; clientY: number; place: MenuPlace };

type CanvasState = {
  nodes: LenzNode[];
  edges: FlowEdge[];
  /** Nodo abierto en modo foco. */
  focusId: string | null;
  dragPreview: DragPreview | null;
  /** Último viewport, para volver al mismo lugar al cambiar de vista. */
  viewport: Viewport | null;
  toast: Toast | null;
  menu: Menu | null;
  /** Ya se leyó el lienzo guardado: desde aquí cada cambio se guarda en el daemon. */
  restored: boolean;
  canUndo: boolean;
  canRedo: boolean;

  /**
   * Guarda el estado actual para poder deshacer lo que viene. Con `key`, varios cambios
   * seguidos con la misma clave (p. ej. escribir en una nota) cuentan como uno solo.
   */
  record: (key?: string) => void;
  undo: () => void;
  redo: () => void;
  /** Olvida el historial (al cargar un lienzo guardado). */
  clearHistory: () => void;

  /** Trae el lienzo guardado en el daemon. Se llama una vez al arrancar. */
  restore: () => Promise<void>;
  openMenu: (menu: Menu) => void;
  closeMenu: () => void;
  /** Crea el nodo elegido en el menú rápido, en su lugar y conectado según `place`. */
  createAt: (kind: ContentKind, place: MenuPlace, launch?: LaunchSpec) => void;
  onNodesChange: (changes: NodeChange<LenzNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<FlowEdge>[]) => void;
  connect: (source: string, target: string) => void;
  /** Crea varias conexiones de una vez (se deshacen juntas). Ignora repetidas y a sí mismo. */
  connectMany: (pairs: [string, string][]) => void;
  /** Cambia el texto de una conexión. Vacío = vuelve al nombre de la relación. */
  renameEdge: (id: string, label: string) => void;
  /** Crea un nodo. Las terminales abren una sesión en el daemon (con `launch`, un agente). */
  addNode: (
    kind: ContentKind,
    position: XYPosition,
    link?: NodeLink,
    launch?: LaunchSpec,
  ) => Promise<void>;
  removeNodes: (ids: string[]) => void;
  /** Arma un flujo de ejemplo (nota → tarea → terminal) alrededor de `center`. */
  seedExample: (center: XYPosition, withTerminal: boolean) => void;
  patchData: <K extends LenzNode["type"]>(
    id: string,
    type: K,
    patch: Partial<Extract<LenzNode, { type: K }>["data"]>,
  ) => void;
  /** Agrupa los nodos seleccionados en un squad nuevo. */
  groupSelection: () => void;
  ungroup: (squadId: string) => void;
  removeFromSquads: (ids: string[]) => void;
  setDragPreview: (preview: DragPreview | null) => void;
  /** Suelta los nodos arrastrados: entran al grupo `target` o salen de los que estaban. */
  commitDrop: (ids: string[], target: string | null) => void;
  setFocus: (id: string | null) => void;
  setViewport: (viewport: Viewport) => void;
  showToast: (text: string) => void;
  /** Refleja las sesiones del daemon como nodos terminal. */
  syncSessions: (sessions: SessionInfo[]) => void;
};

const uid = () => crypto.randomUUID().slice(0, 8);

/** Tamaño real del nodo si ya se midió; si no, el aproximado de su tipo. */
export function nodeSize(node: LenzNode) {
  const fallback = isContent(node)
    ? NODE_SIZE[node.type]
    : { width: node.width ?? 0, height: node.height ?? 0 };
  return {
    width: node.measured?.width ?? node.width ?? fallback.width,
    height: node.measured?.height ?? node.height ?? fallback.height,
  };
}

/** Ajusta el marco de cada grupo a sus nodos (con la vista previa del arrastre, si hay). */
function fitSquads(nodes: LenzNode[], preview: DragPreview | null): LenzNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let changed = false;
  const out = nodes.map((node): LenzNode => {
    if (!isSquad(node)) return node;
    let ids = node.data.members;
    if (preview) {
      ids = ids.filter((id) => !preview.ids.includes(id));
      if (preview.target === node.id) ids = [...ids, ...preview.ids];
    }
    const drop = preview?.target === node.id;
    const members = ids
      .map((id) => byId.get(id))
      .filter((m): m is ContentNode => m !== undefined && isContent(m));
    const dropChanged = (node.data.drop ?? false) !== drop;
    // Un grupo vacío conserva su último marco.
    if (members.length === 0) {
      if (!dropChanged) return node;
      changed = true;
      return { ...node, data: { ...node.data, drop } };
    }
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const m of members) {
      const { width, height } = nodeSize(m);
      x0 = Math.min(x0, m.position.x);
      y0 = Math.min(y0, m.position.y);
      x1 = Math.max(x1, m.position.x + width);
      y1 = Math.max(y1, m.position.y + height);
    }
    const x = x0 - SQUAD_PAD;
    const y = y0 - SQUAD_TOP;
    const width = Math.max(SQUAD_MIN_WIDTH, x1 - x0 + SQUAD_PAD * 2);
    const height = y1 - y0 + SQUAD_TOP + SQUAD_PAD;
    if (
      !dropChanged &&
      node.position.x === x &&
      node.position.y === y &&
      node.width === width &&
      node.height === height
    ) {
      return node;
    }
    changed = true;
    return { ...node, position: { x, y }, width, height, data: { ...node.data, drop } };
  });
  return changed ? out : nodes;
}

/** Quita nodos y todo lo que los referencia (conexiones y pertenencia a grupos). */
function withoutNodes(nodes: LenzNode[], edges: FlowEdge[], ids: Set<string>) {
  return {
    nodes: nodes
      .filter((n) => !ids.has(n.id))
      .map((n): LenzNode => {
        if (!isSquad(n) || !n.data.members.some((id) => ids.has(id))) return n;
        return { ...n, data: { ...n.data, members: n.data.members.filter((id) => !ids.has(id)) } };
      }),
    edges: edges.filter((e) => !ids.has(e.source) && !ids.has(e.target)),
  };
}

const flowEdge = (source: string, target: string): FlowEdge => ({
  id: `e-${uid()}`,
  source,
  target,
  type: "flow",
});

/** Primera celda de la grilla que no pisa ningún nodo. TODO(fase 2): layout persistido. */
function freePosition(nodes: LenzNode[]) {
  const rects = nodes.filter(isContent).map((n) => ({ ...n.position, ...nodeSize(n) }));
  const { width, height } = NODE_SIZE.terminal;
  for (let i = 0; ; i++) {
    const p = gridPosition(i);
    const hit = rects.some(
      (r) => p.x < r.x + r.width && p.x + width > r.x && p.y < r.y + r.height && p.y + height > r.y,
    );
    if (!hit) return p;
  }
}

const terminalNode = (session: SessionInfo, position: XYPosition): TerminalNodeType => ({
  id: session.id,
  type: "terminal",
  position,
  dragHandle: ".node-drag-handle",
  data: {
    title: session.title,
    sessionId: session.id,
    exited: session.exited,
    exitCode: session.exitCode,
  },
});

function nextTaskCode(nodes: LenzNode[]) {
  let max = 0;
  for (const n of nodes) {
    if (n.type !== "task") continue;
    const num = Number(n.data.code.split("-")[1]);
    if (num > max) max = num;
  }
  return `LNZ-${max + 1}`;
}

/** Une un nodo nuevo con el resto según `link`. */
function linkEdges(edges: FlowEdge[], id: string, link: NodeLink | undefined): FlowEdge[] {
  if (link?.from) return [...edges, flowEdge(link.from, id)];
  if (link?.insertOn) {
    const old = edges.find((e) => e.id === link.insertOn);
    if (!old) return edges;
    return [...edges.filter((e) => e !== old), flowEdge(old.source, id), flowEdge(id, old.target)];
  }
  return edges;
}

// Terminales que se están cerrando: la sincronización no debe volver a agregarlas.
const closing = new Set<string>();
// Terminales que el lienzo está abriendo. Mientras haya alguna, la sincronización no agrega
// sesiones nuevas: la que se está abriendo la pone `createTerminal` en su lugar, con su conexión.
let creatingTerminals = 0;
let toastSeq = 0;

/** Cierra la sesión de una terminal que sale del lienzo, sin que la sincronización la reviva. */
function closeTerminal(id: string) {
  closing.add(id);
  void useSessionsStore
    .getState()
    .close(id)
    .finally(() => closing.delete(id));
}

/**
 * Clave de historial para un borrado. React Flow borra primero las conexiones y luego los
 * nodos, en dos llamadas seguidas: con la misma clave se deshacen juntos.
 */
let deleteBatch = 0;
let deleteBatchOpen = false;
function deleteKey() {
  if (!deleteBatchOpen) {
    deleteBatch++;
    deleteBatchOpen = true;
    queueMicrotask(() => {
      deleteBatchOpen = false;
    });
  }
  return `delete:${deleteBatch}`;
}

/** Estado del lienzo en la UI. Las terminales son una copia del daemon. */
export const useCanvasStore = create<CanvasState>((set, get) => ({
  nodes: [],
  edges: [],
  focusId: null,
  dragPreview: null,
  viewport: null,
  toast: null,
  menu: null,
  restored: false,
  canUndo: false,
  canRedo: false,

  record: (key) => {
    const now = Date.now();
    if (key && key === lastKey && now - lastAt < COALESCE_MS) {
      lastAt = now;
      return;
    }
    lastKey = key ?? null;
    lastAt = now;
    const { nodes, edges } = get();
    past.push({ nodes, edges });
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
    set({ canUndo: true, canRedo: false });
  },

  clearHistory: () => {
    past.length = 0;
    future.length = 0;
    lastKey = null;
    set({ canUndo: false, canRedo: false });
  },

  undo: () => {
    const snapshot = past.pop();
    if (!snapshot) return;
    const { nodes, edges } = get();
    future.push({ nodes, edges });
    applySnapshot(snapshot, t().canvas.toasts.undone);
  },

  redo: () => {
    const snapshot = future.pop();
    if (!snapshot) return;
    const { nodes, edges } = get();
    past.push({ nodes, edges });
    applySnapshot(snapshot, t().canvas.toasts.redone);
  },

  restore: async () => {
    if (!hasBackend() || get().restored) return;
    try {
      const json = await loadCanvas();
      const saved = json ? parseCanvas(json) : null;
      if (saved) {
        set((s) => ({
          nodes: fitSquads(saved.nodes, null),
          edges: saved.edges,
          viewport: saved.viewport ?? s.viewport,
        }));
      }
    } catch (error) {
      // Sin lienzo guardado no se guarda nada: así no se pisa uno bueno con uno vacío.
      console.warn("load_canvas", error);
      return;
    }
    get().clearHistory();
    set({ restored: true });
    // Ajusta las terminales guardadas a las sesiones vivas (si ya llegaron del daemon).
    const sessions = useSessionsStore.getState();
    if (sessions.status === "ready") get().syncSessions(sessions.sessions);
  },

  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),

  createAt: (kind, place, launch) => {
    const { width, height } = NODE_SIZE[kind];
    set({ menu: null });
    if (place.kind === "point") {
      void get().addNode(kind, { x: place.x - width / 2, y: place.y - 20 }, undefined, launch);
    } else if (place.kind === "drop") {
      void get().addNode(
        kind,
        { x: place.x, y: place.y - height / 2 },
        { from: place.from },
        launch,
      );
    } else if (place.kind === "insert") {
      void get().addNode(
        kind,
        { x: place.x - width / 2, y: place.y - height / 2 },
        { insertOn: place.edgeId },
        launch,
      );
    } else {
      const from = get().nodes.find((n) => n.id === place.nodeId);
      if (!from) return;
      const size = nodeSize(from);
      void get().addNode(
        kind,
        {
          x: from.position.x + size.width + NEXT_NODE_GAP,
          y: from.position.y + size.height / 2 - height / 2,
        },
        { from: from.id },
        launch,
      );
    }
  },

  onNodesChange: (changes) => {
    const s = get();
    const extra: NodeChange<LenzNode>[] = [];
    const moving = new Set(changes.filter((c) => c.type === "position").map((c) => c.id));
    // Al arrastrar un grupo se mueven sus nodos con él.
    for (const c of changes) {
      if (c.type !== "position" || !c.position) continue;
      const squad = s.nodes.find((n) => n.id === c.id);
      if (!squad || !isSquad(squad)) continue;
      const dx = c.position.x - squad.position.x;
      const dy = c.position.y - squad.position.y;
      if (dx === 0 && dy === 0) continue;
      for (const id of squad.data.members) {
        const m = s.nodes.find((n) => n.id === id);
        if (!m || moving.has(id)) continue;
        moving.add(id);
        extra.push({
          type: "position",
          id,
          position: { x: m.position.x + dx, y: m.position.y + dy },
          dragging: c.dragging,
        });
      }
    }

    const removed = new Set(changes.filter((c) => c.type === "remove").map((c) => c.id));
    if (removed.size > 0) s.record(deleteKey());
    const removedTerminals = s.nodes.filter((n) => removed.has(n.id) && n.type === "terminal");
    let nodes = applyNodeChanges([...changes, ...extra], s.nodes);
    let edges = s.edges;
    if (removed.size > 0) ({ nodes, edges } = withoutNodes(nodes, edges, removed));
    set({ nodes: fitSquads(nodes, s.dragPreview), edges });

    // Borrar una terminal del lienzo termina su proceso, igual que su ✕.
    for (const n of removedTerminals) closeTerminal(n.id);
    if (removed.has(s.focusId ?? "")) set({ focusId: null });
  },

  onEdgesChange: (changes) => {
    if (changes.some((c) => c.type === "remove")) get().record(deleteKey());
    set((s) => ({ edges: applyEdgeChanges(changes, s.edges) }));
  },

  connect: (source, target) => get().connectMany([[source, target]]),

  renameEdge: (id, label) => {
    const edge = get().edges.find((e) => e.id === id);
    const next = label.trim().slice(0, 60);
    if (!edge || (edge.data?.label ?? "") === next) return;
    get().record();
    set((s) => ({
      edges: s.edges.map((e) => (e.id === id ? { ...e, data: next ? { label: next } : {} } : e)),
    }));
  },

  connectMany: (pairs) => {
    const s = get();
    const have = new Set(s.edges.map((e) => `${e.source}>${e.target}`));
    const added: FlowEdge[] = [];
    for (const [source, target] of pairs) {
      const key = `${source}>${target}`;
      if (source === target || have.has(key)) continue;
      have.add(key);
      added.push(flowEdge(source, target));
    }
    if (added.length === 0) return;
    s.record();
    set({ edges: [...s.edges, ...added] });
    if (added.length > 1) s.showToast(t().canvas.toasts.connectionsCreated(added.length));
  },

  addNode: async (kind, position, link, launch) => {
    const pos = { x: snap(position.x), y: snap(position.y) };
    if (kind === "terminal") {
      await createTerminal(pos, link, launch, true);
      return;
    }
    get().record();
    const id = `${kind}-${uid()}`;
    const node: ContentNode =
      kind === "task"
        ? {
            id,
            type: "task",
            position: pos,
            dragHandle: ".node-drag-handle",
            data: emptyTask(nextTaskCode(get().nodes)),
          }
        : {
            id,
            type: "note",
            position: pos,
            dragHandle: ".node-drag-handle",
            data: { text: "" },
          };
    set((s) => ({
      nodes: fitSquads([...s.nodes, node], s.dragPreview),
      edges: linkEdges(s.edges, id, link),
    }));
  },

  seedExample: (center, withTerminal) => {
    get().record();
    const noteId = `note-${uid()}`;
    const taskId = `task-${uid()}`;
    const left = center.x - (withTerminal ? 760 : 330);
    const note: ContentNode = {
      id: noteId,
      type: "note",
      position: { x: snap(left), y: snap(center.y - 80) },
      dragHandle: ".node-drag-handle",
      data: {
        text: t().canvas.example.noteText,
      },
    };
    const task: ContentNode = {
      id: taskId,
      type: "task",
      position: { x: snap(left + NODE_SIZE.note.width + NEXT_NODE_GAP), y: snap(center.y - 100) },
      dragHandle: ".node-drag-handle",
      data: {
        ...emptyTask(nextTaskCode(get().nodes)),
        title: t().canvas.example.taskTitle,
        description: t().canvas.example.taskDescription,
        priority: "high",
        tags: ["ejemplo"],
        items: [
          { id: uid(), text: t().canvas.example.steps[0] ?? "", done: true },
          { id: uid(), text: t().canvas.example.steps[1] ?? "", done: false },
          { id: uid(), text: t().canvas.example.steps[2] ?? "", done: false },
        ],
      },
    };
    set((s) => ({
      nodes: fitSquads([...s.nodes, note, task], s.dragPreview),
      edges: [...s.edges, flowEdge(noteId, taskId)],
    }));
    if (withTerminal) {
      // Sin paso propio en el historial: deshacer el ejemplo quita también su terminal.
      void createTerminal(
        {
          x: snap(task.position.x + NODE_SIZE.task.width + NEXT_NODE_GAP),
          y: snap(center.y - NODE_SIZE.terminal.height / 2),
        },
        { from: taskId },
        undefined,
        false,
      );
    }
  },

  removeNodes: (ids) => get().onNodesChange(ids.map((id) => ({ type: "remove", id }))),

  patchData: (id, type, patch) => {
    // `editTitle` es solo de la interfaz: no cuenta como un cambio que se pueda deshacer.
    if (Object.keys(patch).some((k) => k !== "editTitle")) get().record(`patch:${id}`);
    set((s) => ({
      nodes: fitSquads(
        s.nodes.map((n) =>
          n.id === id && n.type === type
            ? ({ ...n, data: { ...n.data, ...patch } } as LenzNode)
            : n,
        ),
        s.dragPreview,
      ),
    }));
  },

  groupSelection: () => {
    const s = get();
    const ids = s.nodes.filter((n) => n.selected && isContent(n)).map((n) => n.id);
    if (ids.length === 0) {
      s.showToast(t().canvas.toasts.pickToGroup);
      return;
    }
    s.record();
    const squads = s.nodes.filter(isSquad).length;
    const squad: SquadNodeType = {
      id: `squad-${uid()}`,
      type: "squad",
      position: { x: 0, y: 0 },
      width: SQUAD_MIN_WIDTH,
      height: 200,
      zIndex: -1,
      className: "lenz-squad",
      dragHandle: ".squad-drag-handle",
      selected: true,
      data: {
        title: t().canvas.squad.defaultTitle,
        color: SQUAD_COLORS[squads % SQUAD_COLORS.length] ?? "#5b9bff",
        members: ids,
        editTitle: true,
      },
    };
    const picked = new Set(ids);
    const rest = s.nodes.map((n): LenzNode => {
      const base = n.selected ? { ...n, selected: false } : n;
      if (!isSquad(base) || !base.data.members.some((id) => picked.has(id))) return base;
      return {
        ...base,
        data: { ...base.data, members: base.data.members.filter((id) => !picked.has(id)) },
      };
    });
    // Los grupos van primero en la lista: se dibujan debajo de los nodos.
    set({ nodes: fitSquads([squad, ...rest], s.dragPreview) });
  },

  ungroup: (squadId) => {
    get().record();
    const squad = get().nodes.find((n) => n.id === squadId);
    set((s) => ({ nodes: s.nodes.filter((n) => n.id !== squadId) }));
    if (squad && isSquad(squad)) get().showToast(`${squad.data.title} desagrupado`);
  },

  removeFromSquads: (ids) => {
    get().record();
    const out = new Set(ids);
    set((s) => ({
      nodes: fitSquads(
        s.nodes.map((n): LenzNode => {
          if (!isSquad(n) || !n.data.members.some((id) => out.has(id))) return n;
          return {
            ...n,
            data: { ...n.data, members: n.data.members.filter((id) => !out.has(id)) },
          };
        }),
        s.dragPreview,
      ),
    }));
    get().showToast(t().canvas.toasts.ungrouped);
  },

  setDragPreview: (preview) =>
    set((s) => {
      const same =
        preview?.target === s.dragPreview?.target &&
        preview?.ids.join() === s.dragPreview?.ids.join();
      if (same) return s;
      return { dragPreview: preview, nodes: fitSquads(s.nodes, preview) };
    }),

  commitDrop: (ids, target) => {
    const s = get();
    const moved = new Set(ids);
    const before = s.nodes.find(
      (n): n is SquadNodeType => isSquad(n) && n.data.members.some((id) => moved.has(id)),
    );
    const nodes = s.nodes.map((n): LenzNode => {
      if (!isSquad(n)) return n;
      const members = n.data.members.filter((id) => !moved.has(id));
      if (n.id === target) members.push(...ids);
      return { ...n, data: { ...n.data, members } };
    });
    set({ dragPreview: null, nodes: fitSquads(nodes, null) });
    const into = nodes.find((n) => n.id === target);
    if (into && isSquad(into) && before?.id !== target) s.showToast(`→ ${into.data.title}`);
    else if (!target && before) s.showToast(t().canvas.toasts.outOf(before.data.title));
  },

  setFocus: (id) => set({ focusId: id }),
  setViewport: (viewport) => set({ viewport }),
  showToast: (text) => set({ toast: { id: ++toastSeq, text } }),

  syncSessions: (sessions) => {
    const s = get();
    const alive = new Map(sessions.map((x) => [x.id, x]));
    const known = new Set(s.nodes.map((n) => n.id));
    let nodes = s.nodes.map((n): LenzNode => {
      if (n.type !== "terminal") return n;
      const info = alive.get(n.id);
      if (
        !info ||
        (info.title === n.data.title &&
          info.exited === n.data.exited &&
          info.exitCode === n.data.exitCode)
      ) {
        return n;
      }
      return {
        ...n,
        data: { ...n.data, title: info.title, exited: info.exited, exitCode: info.exitCode },
      };
    });
    if (nodes.every((n, i) => n === s.nodes[i])) nodes = s.nodes;
    let edges = s.edges;
    for (const info of sessions) {
      if (known.has(info.id) || closing.has(info.id) || creatingTerminals > 0) continue;
      // Una sesión abierta fuera del lienzo (p. ej. en la vista Terminal) no es un cambio que se
      // pueda deshacer: entra también en el historial para que deshacer no la cierre.
      const node = terminalNode(info, freePosition(nodes));
      nodes = [...nodes, node];
      addToHistory(node);
    }
    const gone = new Set(
      nodes.filter((n) => n.type === "terminal" && !alive.has(n.id)).map((n) => n.id),
    );
    if (gone.size > 0) ({ nodes, edges } = withoutNodes(nodes, edges, gone));
    if (nodes === s.nodes && edges === s.edges) return;
    set({
      nodes: fitSquads(nodes, s.dragPreview),
      edges,
      focusId: s.focusId && gone.has(s.focusId) ? null : s.focusId,
    });
  },
}));

// ---------- Deshacer / rehacer ----------
type Snapshot = { nodes: LenzNode[]; edges: FlowEdge[] };
const HISTORY_LIMIT = 100;
/** Cambios con la misma clave dentro de este tiempo se deshacen juntos (p. ej. al escribir). */
const COALESCE_MS = 1200;
const past: Snapshot[] = [];
const future: Snapshot[] = [];
let lastKey: string | null = null;
let lastAt = 0;

/** Agrega una terminal a todos los estados guardados del historial. */
function addToHistory(node: TerminalNodeType) {
  for (const stack of [past, future]) {
    for (let i = 0; i < stack.length; i++) {
      const snapshot = stack[i];
      if (snapshot && !snapshot.nodes.some((n) => n.id === node.id)) {
        stack[i] = { ...snapshot, nodes: [...snapshot.nodes, node] };
      }
    }
  }
}

/**
 * Abre una terminal y la pone en `position`, conectada según `link`. Con `recordHistory`, crearla
 * se puede deshacer (deshacer cierra su sesión). El paso se guarda cuando la sesión ya llegó:
 * así un intento fallido no deja un paso vacío en el historial.
 */
async function createTerminal(
  position: XYPosition,
  link: NodeLink | undefined,
  launch: LaunchSpec | undefined,
  recordHistory: boolean,
) {
  creatingTerminals++;
  let session: SessionInfo | null;
  try {
    session = await useSessionsStore.getState().create(launch);
  } finally {
    creatingTerminals--;
  }
  const store = useCanvasStore.getState();
  if (!session) {
    store.showToast(t().canvas.terminal.openFailed);
  } else if (!store.nodes.some((n) => n.id === session.id) && !closing.has(session.id)) {
    if (recordHistory) store.record();
    const node = terminalNode(session, position);
    useCanvasStore.setState((s) => ({
      nodes: fitSquads([...s.nodes, node], s.dragPreview),
      edges: linkEdges(s.edges, node.id, link),
    }));
  }
  // Las sesiones que se abrieron mientras tanto en otro lado entran ahora.
  const sessions = useSessionsStore.getState();
  if (sessions.status === "ready") useCanvasStore.getState().syncSessions(sessions.sessions);
}

/** Vuelve a un estado guardado. Las terminales se ajustan a las sesiones vivas del daemon. */
function applySnapshot(snapshot: Snapshot, label: string) {
  lastKey = null;
  const store = useCanvasStore.getState();
  // Las terminales que no estaban en ese estado se crearon después (o se borran al rehacer):
  // volver a él cierra su sesión, igual que borrarlas.
  const kept = new Set(snapshot.nodes.map((n) => n.id));
  for (const n of store.nodes) {
    if (n.type === "terminal" && !kept.has(n.id)) closeTerminal(n.id);
  }
  const nodes = snapshot.nodes.map((n): LenzNode => (n.selected ? { ...n, selected: false } : n));
  useCanvasStore.setState({
    nodes: fitSquads(nodes, null),
    edges: snapshot.edges,
    dragPreview: null,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  });
  const sessions = useSessionsStore.getState();
  // Un proceso que ya terminó no se puede revivir: esa terminal no vuelve.
  const lost = nodes.some(
    (n) => n.type === "terminal" && !sessions.sessions.some((x) => x.id === n.id),
  );
  if (sessions.status === "ready") store.syncSessions(sessions.sessions);
  const { focusId } = useCanvasStore.getState();
  if (focusId && !useCanvasStore.getState().nodes.some((n) => n.id === focusId)) {
    useCanvasStore.setState({ focusId: null });
  }
  store.showToast(lost ? t().canvas.toasts.terminalLost(label) : label);
}

// Guardado automático: un momento después del último cambio, el lienzo va al daemon.
const SAVE_DELAY_MS = 600;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
useCanvasStore.subscribe((state, prev) => {
  if (!state.restored) return;
  const changed =
    state.nodes !== prev.nodes || state.edges !== prev.edges || state.viewport !== prev.viewport;
  if (!changed) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const { nodes, edges, viewport } = useCanvasStore.getState();
    saveCanvas(serializeCanvas({ nodes, edges, viewport })).catch((error: unknown) =>
      console.warn("save_canvas", error),
    );
  }, SAVE_DELAY_MS);
});

// Las sesiones del daemon se reflejan en el lienzo apenas cambian.
useSessionsStore.subscribe((state, prev) => {
  if (state.sessions !== prev.sessions) useCanvasStore.getState().syncSessions(state.sessions);
});
