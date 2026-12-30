import type {
  applyEdgeChanges,
  applyNodeChanges,
  EdgeChange,
  NodeChange,
  Viewport,
  XYPosition,
} from "@xyflow/react";
import { create } from "zustand";
import { launchSpec } from "@/agents/profiles";
import { dropBrowserSession, sessionBrowserId } from "@/browser/browser-session";
import { applyAgentPlans } from "@/canvas/agent-plan";
import {
  collapsedSquadWidth,
  gridPosition,
  NEXT_NODE_GAP,
  NODE_SIZE,
  SQUAD_COLLAPSED_HEIGHT,
  SQUAD_COLORS,
  SQUAD_MIN_WIDTH,
  SQUAD_PAD,
  SQUAD_TOP,
  snap,
  TERMINAL_NODE_GRID,
  TERMINAL_NODE_WIDTH,
} from "@/canvas/layout";
import { parseCanvas, serializeCanvas } from "@/canvas/persistence";
import {
  type ContentKind,
  type ContentNode,
  emptyTask,
  emptyTimer,
  type FlowEdge,
  isContent,
  isSquad,
  type LenzNode,
  type SquadNodeType,
  type TerminalNodeType,
} from "@/canvas/types";
import { t } from "@/i18n/i18n";
import {
  hasBackend,
  type LaunchSpec,
  loadCanvas,
  onBrowserOpened,
  type SessionInfo,
  saveCanvas,
  stopBrowser,
} from "@/lib/ipc";
import {
  activeProjectPath,
  canvasIdOf,
  LEGACY_CANVAS,
  sessionsOfActiveProject,
} from "@/projects/project-sessions";
import { useSessionsStore } from "./sessions-store";
import { useSettingsStore } from "./settings-store";
import { showToast } from "./toast-store";
import { useWorkspaceStore } from "./workspace-store";

/** Cómo se engancha un nodo nuevo al resto: después de otro, o en medio de una conexión. */
type NodeLink = { from?: string; insertOn?: string };

/** Nodos que se están arrastrando y el grupo sobre el que caerían. */
type DragPreview = { ids: string[]; target: string | null };

/** Dónde va el nodo que se elija en el menú rápido. */
type MenuPlace =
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
  /** Nodo al que se pidió llevar la vista (desde un panel); el lienzo lo atiende y lo limpia. */
  revealId: string | null;
  /** Nodos que se encuadran junto con `revealId` (p. ej. la terminal recién lanzada a una tarea). */
  revealAlso: string[];
  dragPreview: DragPreview | null;
  /** Último viewport, para volver al mismo lugar al cambiar de vista. */
  viewport: Viewport | null;
  menu: Menu | null;
  /** Ya se leyó el lienzo guardado: desde aquí cada cambio se guarda en el daemon. */
  restored: boolean;
  /** Lienzo que se está viendo: el id del proyecto activo (`"main"` sin proyectos). */
  canvasId: string;
  /** Sube cada vez que se termina de cargar un lienzo (la vista se vuelve a montar con él). */
  version: number;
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

  /** Trae el lienzo del proyecto activo. Se llama al arrancar. */
  restore: () => Promise<void>;
  /** Cambia al lienzo `id` (al cambiar de proyecto): guarda el actual y carga ese. */
  openCanvas: (id: string) => Promise<void>;
  openMenu: (menu: Menu) => void;
  closeMenu: () => void;
  /** Crea el nodo elegido en el menú rápido, en su lugar y conectado según `place`. */
  /** Crea el nodo; la promesa termina cuando ya está en el lienzo (las terminales tardan). */
  createAt: (kind: ContentKind, place: MenuPlace, launch?: LaunchSpec) => Promise<void>;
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
  patchData: <K extends LenzNode["type"]>(
    id: string,
    type: K,
    patch: Partial<Extract<LenzNode, { type: K }>["data"]>,
  ) => void;
  /** Agrupa los nodos seleccionados en un squad nuevo. */
  groupSelection: () => void;
  ungroup: (squadId: string) => void;
  /** Pliega el grupo (solo se ve su nombre) o lo vuelve a abrir. */
  toggleSquad: (squadId: string) => void;
  removeFromSquads: (ids: string[]) => void;
  setDragPreview: (preview: DragPreview | null) => void;
  /** Suelta los nodos arrastrados: entran al grupo `target` o salen de los que estaban. */
  /**
   * Suelta `ids` dentro de `target` (o fuera de todo grupo). `frames`: el marco de cada grupo al
   * empezar el arrastre; vuelven a él, así no quedan agrandados por donde pasó el nodo.
   */
  commitDrop: (
    ids: string[],
    target: string | null,
    frames?: { id: string; x: number; y: number; width: number; height: number }[],
  ) => void;
  setFocus: (id: string | null) => void;
  /** Selecciona el nodo y centra la vista en él (y en `also`, si se pasan: se ven todos). */
  reveal: (id: string | null, also?: string[]) => void;
  setViewport: (viewport: Viewport) => void;
  /** Refleja las sesiones del daemon como nodos terminal. */
  syncSessions: (sessions: SessionInfo[]) => void;
};

const uid = () => crypto.randomUUID().slice(0, 8);

/** Campos que cambian solos o son de la interfaz: no entran al historial de deshacer. */
const NOT_UNDOABLE = new Set(["editTitle", "startedAt", "elapsedMs"]);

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

/**
 * Mantiene a los nodos de cada grupo dentro de su marco (con la vista previa del arrastre, si hay).
 * El marco es del usuario: queda quieto al mover los nodos de adentro y solo crece si alguno se
 * sale. Un grupo nuevo (sin medidas) se ajusta justo a sus nodos.
 */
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
    // Plegado, su barra no sigue a los nodos (están escondidos): se ajusta al abrirlo.
    if (node.data.collapsed) {
      if (!dropChanged) return node;
      changed = true;
      return { ...node, data: { ...node.data, drop } };
    }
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
    // Lo mínimo que necesitan sus nodos, unido al marco que ya tiene.
    let left = x0 - SQUAD_PAD;
    let top = y0 - SQUAD_TOP;
    let right = Math.max(x1 + SQUAD_PAD, left + SQUAD_MIN_WIDTH);
    let bottom = y1 + SQUAD_PAD;
    if (node.width && node.height) {
      left = Math.min(left, node.position.x);
      top = Math.min(top, node.position.y);
      right = Math.max(right, node.position.x + node.width);
      bottom = Math.max(bottom, node.position.y + node.height);
    }
    const x = left;
    const y = top;
    const width = right - left;
    const height = bottom - top;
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

/** El grupo plegado se abre con el tamaño que tenía; el abierto se pliega a su barra. */
function toggled(squad: SquadNodeType): SquadNodeType {
  const { collapsed, ...data } = squad.data;
  if (collapsed) return { ...squad, ...collapsed, data };
  const { width, height } = nodeSize(squad);
  return {
    ...squad,
    width: collapsedSquadWidth(squad.data.title),
    height: SQUAD_COLLAPSED_HEIGHT,
    data: { ...data, collapsed: { width, height } },
  };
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

/**
 * Cómo se aplican los cambios que manda React Flow. Los registra `Canvas` al cargarse: así este
 * store (que la app carga al arrancar) no importa React Flow, y React Flow viaja solo en el chunk
 * diferido del lienzo. Solo React Flow, montado dentro de `Canvas`, manda esos cambios.
 */
let changeAppliers: {
  nodes: typeof applyNodeChanges<LenzNode>;
  edges: typeof applyEdgeChanges<FlowEdge>;
} | null = null;

export function registerChangeAppliers(appliers: NonNullable<typeof changeAppliers>) {
  changeAppliers = appliers;
}

function appliers() {
  if (!changeAppliers) throw new Error("canvas-store: falta registerChangeAppliers (ver Canvas)");
  return changeAppliers;
}

/** Primera celda de la grilla que no pisa ningún nodo. TODO(fase 2): layout persistido. */
/** Margen desde la esquina visible del lienzo para las terminales que llegan de afuera. */
const ARRIVAL_MARGIN = 80;

/**
 * Esquina superior izquierda de lo que se está viendo, en coordenadas del lienzo (con margen y en
 * la grilla). Sin vista guardada, el origen.
 */
export function visibleOrigin(viewport: Viewport | null): XYPosition {
  if (!viewport || viewport.zoom <= 0) return { x: 0, y: 0 };
  return {
    x: snap(-viewport.x / viewport.zoom + ARRIVAL_MARGIN),
    y: snap(-viewport.y / viewport.zoom + ARRIVAL_MARGIN),
  };
}

/**
 * Primer hueco libre de la grilla a partir de `origin`. Las terminales abiertas fuera del lienzo
 * (p. ej. en la vista Terminal) caen donde se está mirando: con la grilla desde (0, 0) quedaban
 * lejos de la vista y parecía que no habían llegado.
 */
export function freePosition(nodes: LenzNode[], origin: XYPosition = { x: 0, y: 0 }) {
  const rects = nodes.filter(isContent).map((n) => ({ ...n.position, ...nodeSize(n) }));
  const { width, height } = NODE_SIZE.terminal;
  for (let i = 0; ; i++) {
    const cell = gridPosition(i);
    const p = { x: origin.x + cell.x, y: origin.y + cell.y };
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
    dormant: !!session.dormant,
    conversation: session.conversation ?? null,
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
/** El nodo ampliado de cada lienzo (por proyecto) mientras la app está abierta. */
const focusByCanvas = new Map<string, string | null>();

export const useCanvasStore = create<CanvasState>((set, get) => ({
  nodes: [],
  edges: [],
  focusId: null,
  revealId: null,
  revealAlso: [],
  dragPreview: null,
  viewport: null,
  menu: null,
  restored: false,
  canvasId: LEGACY_CANVAS,
  version: 0,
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

  restore: () => get().openCanvas(canvasIdOf(useSettingsStore.getState().settings.activeProject)),

  openCanvas: async (id) => {
    if (!hasBackend()) return;
    const current = get();
    if (current.restored && current.canvasId === id) return;
    // Lo pendiente del lienzo que se deja va al daemon antes de cambiar.
    flushSave();
    const token = ++loadToken;
    // El nodo ampliado del lienzo que se deja se recuerda, para volver a él igual.
    if (current.canvasId) focusByCanvas.set(current.canvasId, current.focusId);
    set({
      canvasId: id,
      restored: false,
      nodes: [],
      edges: [],
      viewport: null,
      focusId: null,
      menu: null,
      dragPreview: null,
    });
    get().clearHistory();
    let saved: ReturnType<typeof parseCanvas> = null;
    try {
      let json = await loadCanvas(id);
      // El lienzo de antes de los proyectos pasa al primer proyecto que se abre.
      const settings = useSettingsStore.getState();
      if (json === null && id !== LEGACY_CANVAS && !settings.settings.legacyCanvasMoved) {
        json = await loadCanvas(LEGACY_CANVAS);
        if (json !== null) settings.update({ legacyCanvasMoved: true });
      }
      saved = json ? parseCanvas(json) : null;
    } catch (error) {
      // Sin lienzo guardado no se guarda nada: así no se pisa uno bueno con uno vacío.
      console.warn("load_canvas", error);
      return;
    }
    // Mientras tanto se pidió otro lienzo: este ya no se muestra.
    if (token !== loadToken) return;
    const nodes = saved ? fitSquads(saved.nodes, null) : [];
    const focus = focusByCanvas.get(id) ?? null;
    set((s) => ({
      nodes,
      edges: saved?.edges ?? [],
      viewport: saved?.viewport ?? null,
      restored: true,
      version: s.version + 1,
      focusId: focus && nodes.some((n) => n.id === focus) ? focus : null,
    }));
    // Ajusta las terminales guardadas a las sesiones vivas (si ya llegaron del daemon).
    const sessions = useSessionsStore.getState();
    if (sessions.status === "ready") get().syncSessions(sessions.sessions);
  },

  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),

  createAt: async (kind, place, launch) => {
    const { width, height } = NODE_SIZE[kind];
    set({ menu: null });
    if (place.kind === "point") {
      await get().addNode(kind, { x: place.x - width / 2, y: place.y - 20 }, undefined, launch);
    } else if (place.kind === "drop") {
      await get().addNode(
        kind,
        { x: place.x, y: place.y - height / 2 },
        { from: place.from },
        launch,
      );
    } else if (place.kind === "insert") {
      await get().addNode(
        kind,
        { x: place.x - width / 2, y: place.y - height / 2 },
        { insertOn: place.edgeId },
        launch,
      );
    } else {
      const from = get().nodes.find((n) => n.id === place.nodeId);
      if (!from) return;
      const size = nodeSize(from);
      await get().addNode(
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
    // Agrandar un grupo desde arriba o la izquierda también cambia su posición: eso no mueve sus
    // nodos. (El arrastre siempre trae `dragging`; el cambio de tamaño, no.)
    const resizing = new Set(
      changes.flatMap((c) => (c.type === "dimensions" && c.resizing ? [c.id] : [])),
    );
    // Al arrastrar un grupo se mueven sus nodos con él.
    for (const c of changes) {
      if (c.type !== "position" || !c.position || resizing.has(c.id)) continue;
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

    // Cambiar el tamaño de un grupo o una terminal a mano se deshace de una vez (el arrastre manda
    // muchos cambios).
    for (const c of changes) {
      if (
        c.type === "dimensions" &&
        c.resizing &&
        s.nodes.some((n) => n.id === c.id && (isSquad(n) || n.type === "terminal"))
      ) {
        s.record(`resize:${c.id}`);
      }
    }

    const removed = new Set(changes.filter((c) => c.type === "remove").map((c) => c.id));
    if (removed.size > 0) s.record(deleteKey());
    const removedTerminals = s.nodes.filter((n) => removed.has(n.id) && n.type === "terminal");
    const removedBrowsers = s.nodes.filter((n) => removed.has(n.id) && n.type === "browser");
    let nodes = appliers().nodes([...changes, ...extra], s.nodes);
    let edges = s.edges;
    if (removed.size > 0) ({ nodes, edges } = withoutNodes(nodes, edges, removed));
    set({ nodes: fitSquads(nodes, s.dragPreview), edges });

    // Borrar una terminal del lienzo termina su proceso, igual que su ✕.
    for (const n of removedTerminals) closeTerminal(n.id);
    // Y borrar un navegador lo cierra, con su perfil.
    for (const n of removedBrowsers) closeBrowser(n.id);
    if (removed.has(s.focusId ?? "")) set({ focusId: null });
  },

  onEdgesChange: (changes) => {
    if (changes.some((c) => c.type === "remove")) get().record(deleteKey());
    set((s) => ({ edges: appliers().edges(changes, s.edges) }));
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
    if (added.length > 1) showToast(t().canvas.toasts.connectionsCreated(added.length));
  },

  addNode: async (kind, position, link, launch) => {
    const pos = { x: snap(position.x), y: snap(position.y) };
    if (kind === "terminal") {
      await createTerminal(pos, link, launch, true);
      return;
    }
    if (kind === "browser") {
      await createBrowser(pos, link);
      return;
    }
    get().record();
    const id = `${kind}-${uid()}`;
    const base = { id, position: pos, dragHandle: ".node-drag-handle" };
    const node: ContentNode =
      kind === "task"
        ? { ...base, type: "task", data: emptyTask(nextTaskCode(get().nodes)) }
        : kind === "timer"
          ? { ...base, type: "timer", data: emptyTimer() }
          : kind === "metrics"
            ? { ...base, type: "metrics", data: { provider: null } }
            : { ...base, type: "note", data: { text: "" } };
    set((s) => ({
      nodes: fitSquads([...s.nodes, node], s.dragPreview),
      edges: linkEdges(s.edges, id, link),
    }));
  },

  removeNodes: (ids) => get().onNodesChange(ids.map((id) => ({ type: "remove", id }))),

  patchData: (id, type, patch) => {
    // Lo que es solo de la interfaz o del reloj no cuenta como un cambio que se pueda deshacer.
    if (Object.keys(patch).some((k) => !NOT_UNDOABLE.has(k))) get().record(`patch:${id}`);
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
      showToast(t().canvas.toasts.pickToGroup);
      return;
    }
    s.record();
    const squads = s.nodes.filter(isSquad).length;
    const squad: SquadNodeType = {
      id: `squad-${uid()}`,
      type: "squad",
      // Sin medidas: el primer ajuste lo deja justo alrededor de sus nodos.
      position: { x: 0, y: 0 },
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
    if (squad && isSquad(squad)) showToast(t().canvas.toasts.squadUngrouped(squad.data.title));
  },

  toggleSquad: (squadId) => {
    get().record();
    set((s) => ({
      nodes: fitSquads(
        s.nodes.map((n): LenzNode => (n.id === squadId && isSquad(n) ? toggled(n) : n)),
        s.dragPreview,
      ),
    }));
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
    showToast(t().canvas.toasts.ungrouped);
  },

  setDragPreview: (preview) =>
    set((s) => {
      const same =
        preview?.target === s.dragPreview?.target &&
        preview?.ids.join() === s.dragPreview?.ids.join();
      if (same) return s;
      return { dragPreview: preview, nodes: fitSquads(s.nodes, preview) };
    }),

  commitDrop: (ids, target, frames = []) => {
    const s = get();
    const moved = new Set(ids);
    const start = new Map(frames.map((f) => [f.id, f]));
    const before = s.nodes.find(
      (n): n is SquadNodeType => isSquad(n) && n.data.members.some((id) => moved.has(id)),
    );
    const nodes = s.nodes.map((n): LenzNode => {
      if (!isSquad(n)) return n;
      const members = n.data.members.filter((id) => !moved.has(id));
      if (n.id === target) members.push(...ids);
      const f = start.get(n.id);
      const frame = f ? { position: { x: f.x, y: f.y }, width: f.width, height: f.height } : {};
      return { ...n, ...frame, data: { ...n.data, members } };
    });
    set({ dragPreview: null, nodes: fitSquads(nodes, null) });
    const into = nodes.find((n) => n.id === target);
    if (into && isSquad(into) && before?.id !== target) showToast(`→ ${into.data.title}`);
    else if (!target && before) showToast(t().canvas.toasts.outOf(before.data.title));
  },

  setFocus: (id) => set({ focusId: id }),
  reveal: (id, also = []) =>
    set((s) => {
      if (id === null || !s.nodes.some((n) => n.id === id)) {
        return { revealId: null, revealAlso: [] };
      }
      // Si está dentro de un grupo plegado, el grupo se abre para que se vea.
      const shown = new Set([id, ...also]);
      const opened = s.nodes.map(
        (n): LenzNode =>
          isSquad(n) && n.data.collapsed && n.data.members.some((m) => shown.has(m))
            ? toggled(n)
            : n,
      );
      return {
        revealId: id,
        revealAlso: also,
        // Desde el modo foco no se vería: se sale de él.
        focusId: null,
        nodes: fitSquads(
          opened.map((n) => ((n.id === id) === !!n.selected ? n : { ...n, selected: n.id === id })),
          s.dragPreview,
        ),
      };
    }),
  setViewport: (viewport) => set({ viewport }),

  syncSessions: (all) => {
    const s = get();
    // Solo las terminales del proyecto de este lienzo. Las dormidas (de antes de reiniciar el
    // daemon) se quedan con su lugar, su grupo y sus conexiones: el nodo ofrece reanudarlas.
    // Las del Chat no tienen nodo hasta que se piden ("Ver en el lienzo"); hasta saber cuáles
    // son (se leen del daemon), no se suma ninguna terminal nueva.
    const { chatOnly, chatOnlyLoaded } = useWorkspaceStore.getState();
    const sessions = sessionsOfActiveProject(all).filter((x) => !chatOnly[x.id]);
    const alive = new Map(sessions.map((x) => [x.id, x]));
    // Reanudar crea una sesión nueva: el nodo de la vieja pasa a ella, en el mismo lugar.
    const { replacedBy } = useSessionsStore.getState();
    const renames = new Map<string, string>();
    for (const n of s.nodes) {
      const next = n.type === "terminal" && !alive.has(n.id) ? replacedBy[n.id] : undefined;
      if (next && alive.has(next) && !s.nodes.some((m) => m.id === next)) renames.set(n.id, next);
    }
    let { nodes, edges } =
      renames.size > 0 ? renameNodes({ nodes: s.nodes, edges: s.edges }, renames) : s;
    if (renames.size > 0) renameInHistory(renames);
    const known = new Set(nodes.map((n) => n.id));
    const synced = nodes.map((n): LenzNode => {
      if (n.type !== "terminal") return n;
      const info = alive.get(n.id);
      if (!info) return n;
      const data = {
        ...n.data,
        title: info.title,
        exited: info.exited,
        exitCode: info.exitCode,
        dormant: !!info.dormant,
        conversation: info.conversation ?? null,
      };
      const same =
        data.title === n.data.title &&
        data.exited === n.data.exited &&
        data.exitCode === n.data.exitCode &&
        data.dormant === !!n.data.dormant &&
        data.conversation === (n.data.conversation ?? null);
      return same ? n : { ...n, data };
    });
    if (synced.some((n, i) => n !== nodes[i])) nodes = synced;
    const origin = visibleOrigin(s.viewport);
    for (const info of sessions) {
      if (known.has(info.id) || closing.has(info.id) || creatingTerminals > 0) continue;
      if (!chatOnlyLoaded) continue;
      // Una sesión abierta fuera del lienzo (p. ej. desde el Chat) no es un cambio que se pueda
      // deshacer: entra también en el historial para que deshacer no la cierre.
      const node = terminalNode(info, freePosition(nodes, origin));
      nodes = [...nodes, node];
      addToHistory(node);
    }
    const gone = new Set(
      nodes.filter((n) => n.type === "terminal" && !alive.has(n.id)).map((n) => n.id),
    );
    if (gone.size > 0) ({ nodes, edges } = withoutNodes(nodes, edges, gone));
    if (nodes === s.nodes && edges === s.edges) return;
    const focusId = s.focusId ? (renames.get(s.focusId) ?? s.focusId) : null;
    set({
      nodes: fitSquads(nodes, s.dragPreview),
      edges,
      focusId: focusId && gone.has(focusId) ? null : focusId,
    });
  },
}));

/**
 * Cambia ids de nodos (viejo → nuevo) en los nodos, sus conexiones y los miembros de los grupos.
 * Lo usa reanudar: la terminal es otra sesión, pero el nodo es el mismo.
 */
export function renameNodes(
  state: { nodes: LenzNode[]; edges: FlowEdge[] },
  renames: Map<string, string>,
): { nodes: LenzNode[]; edges: FlowEdge[] } {
  const to = (id: string) => renames.get(id) ?? id;
  const nodes = state.nodes.map((n): LenzNode => {
    const next = renames.get(n.id);
    if (next && n.type === "terminal") {
      return { ...n, id: next, data: { ...n.data, sessionId: next } };
    }
    if (isSquad(n) && n.data.members.some((id) => renames.has(id))) {
      return { ...n, data: { ...n.data, members: n.data.members.map(to) } };
    }
    return n;
  });
  const edges = state.edges.map((e) =>
    renames.has(e.source) || renames.has(e.target)
      ? { ...e, source: to(e.source), target: to(e.target) }
      : e,
  );
  return { nodes, edges };
}

// ---------- Deshacer / rehacer ----------
type Snapshot = { nodes: LenzNode[]; edges: FlowEdge[] };
const HISTORY_LIMIT = 100;
/** Cambios con la misma clave dentro de este tiempo se deshacen juntos (p. ej. al escribir). */
const COALESCE_MS = 1200;
const past: Snapshot[] = [];
const future: Snapshot[] = [];
let lastKey: string | null = null;
let lastAt = 0;

/**
 * Reanuda la conversación de Claude de una terminal dormida o terminada. El nodo pasa a la
 * sesión nueva en `syncSessions` (ver `replacedBy`).
 */
export async function resumeTerminal(sessionId: string) {
  const old = useSessionsStore.getState().sessions.find((x) => x.id === sessionId);
  if (!old?.exited || !(old.conversation || old.dormant)) return;
  // Nace del tamaño del nodo, como las terminales que se abren en el lienzo (ver
  // TERMINAL_NODE_GRID): si naciera más grande, al achicarse quedarían líneas vacías arriba.
  const session = await useSessionsStore.getState().resume(old, TERMINAL_NODE_GRID);
  if (!session) showToast(t().terminal.resume.failed);
}

/** Una terminal reanudada sigue siendo el mismo nodo también al deshacer o rehacer. */
function renameInHistory(renames: Map<string, string>) {
  for (const stack of [past, future]) {
    for (let i = 0; i < stack.length; i++) {
      const snapshot = stack[i];
      if (snapshot) stack[i] = renameNodes(snapshot, renames);
    }
  }
}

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
/** Cierra el navegador de un nodo que sale del lienzo y borra su perfil. */
function closeBrowser(id: string) {
  dropBrowserSession(id);
  if (hasBackend()) void stopBrowser(id, true).catch(() => {});
}

/** Pone un nodo Navegador `id` en el lienzo (sin abrir nada: lo abre el nodo al verse). */
function addBrowserNode(id: string, position: XYPosition, link?: NodeLink) {
  const node: ContentNode = {
    id,
    type: "browser",
    position,
    dragHandle: ".node-drag-handle",
    data: { title: t().canvas.browser.defaultTitle },
  };
  useCanvasStore.setState((s) => ({
    nodes: fitSquads([...s.nodes, node], s.dragPreview),
    edges: linkEdges(s.edges, id, link),
  }));
}

/**
 * Desde el dock: una terminal con Claude Code y, a su derecha, su navegador, conectados. Todo
 * Claude de Lenz trae el MCP del navegador (lo agrega el daemon); el navegador es el de esa
 * sesión, así que la terminal sale enseguida y el navegador se abre mientras tanto.
 */
async function createBrowser(position: XYPosition, link: NodeLink | undefined) {
  const claude =
    hasBackend() && !link
      ? useSettingsStore
          .getState()
          .settings.profiles.find((p) => p.provider === "claude" && p.command.trim())
      : undefined;
  useCanvasStore.getState().record();
  if (claude) {
    const spec = launchSpec(claude);
    spec.command = [...spec.command, "--append-system-prompt", t().canvas.browser.agentPrompt];
    spec.title = t().canvas.browser.agentTitle;
    const terminal = await createTerminal(
      { x: snap(position.x - TERMINAL_NODE_WIDTH - NEXT_NODE_GAP), y: position.y },
      undefined,
      spec,
      false,
    );
    if (terminal) {
      const id = sessionBrowserId(terminal);
      addBrowserNode(id, position);
      useCanvasStore.getState().connect(terminal, id);
      return;
    }
  } else if (hasBackend() && !link) {
    showToast(t().canvas.browser.noClaude);
  }
  addBrowserNode(`browser-${uid()}`, position, link);
}

/**
 * El Claude de una terminal abrió su navegador (lo pidió con una herramienta): su nodo aparece a
 * la derecha de la terminal, conectado. Si la terminal no está en este lienzo, solo se avisa.
 */
function showSessionBrowser(id: string, session: string) {
  const store = useCanvasStore.getState();
  if (store.nodes.some((n) => n.id === id)) return;
  const terminal = store.nodes.find((n) => n.id === session && n.type === "terminal");
  if (!terminal) {
    showToast(t().canvas.browser.openedElsewhere);
    return;
  }
  store.record();
  const size = nodeSize(terminal);
  addBrowserNode(id, {
    x: snap(terminal.position.x + size.width + NEXT_NODE_GAP),
    y: snap(terminal.position.y),
  });
  useCanvasStore.getState().connect(session, id);
  showToast(t().canvas.browser.opened);
}

if (hasBackend()) void onBrowserOpened(showSessionBrowser);

async function createTerminal(
  position: XYPosition,
  link: NodeLink | undefined,
  launch: LaunchSpec | undefined,
  recordHistory: boolean,
): Promise<string | null> {
  creatingTerminals++;
  let session: SessionInfo | null;
  try {
    // En la carpeta del proyecto (como las de la vista Terminal).
    session = await useSessionsStore
      .getState()
      .create(launch, activeProjectPath(), TERMINAL_NODE_GRID);
  } finally {
    creatingTerminals--;
  }
  const store = useCanvasStore.getState();
  if (!session) {
    showToast(t().canvas.terminal.openFailed);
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
  return session?.id ?? null;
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
  showToast(lost ? t().canvas.toasts.terminalLost(label) : label);
}

// Guardado automático: un momento después del último cambio, el lienzo va al daemon.
const SAVE_DELAY_MS = 600;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Cuenta las cargas: una que termina tarde (ya se cambió de lienzo) no se aplica. */
let loadToken = 0;

function saveNow() {
  const { nodes, edges, viewport, canvasId, restored } = useCanvasStore.getState();
  if (!restored) return;
  saveCanvas(canvasId, serializeCanvas({ nodes, edges, viewport })).catch((error: unknown) =>
    console.warn("save_canvas", error),
  );
}

/** Guarda ya lo que estaba esperando (antes de cambiar de lienzo). */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  saveNow();
}

useCanvasStore.subscribe((state, prev) => {
  if (!state.restored || state.canvasId !== prev.canvasId) return;
  const changed =
    state.nodes !== prev.nodes || state.edges !== prev.edges || state.viewport !== prev.viewport;
  if (!changed) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, SAVE_DELAY_MS);
});

// Al cambiar de proyecto (en cualquier vista), el lienzo pasa al de ese proyecto.
useSettingsStore.subscribe((state, prev) => {
  if (state.settings.activeProject === prev.settings.activeProject) return;
  if (!useCanvasStore.getState().restored && useCanvasStore.getState().canvasId === LEGACY_CANVAS) {
    // Todavía no se cargó nada (los ajustes llegaron antes que el lienzo): lo hace `restore`.
    if (loadToken === 0) return;
  }
  void useCanvasStore.getState().openCanvas(canvasIdOf(state.settings.activeProject));
});

// Las sesiones del daemon se reflejan en el lienzo apenas cambian.
useSessionsStore.subscribe((state, prev) => {
  if (state.sessions !== prev.sessions) useCanvasStore.getState().syncSessions(state.sessions);
});

// El proyecto de una sesión puede cambiar sin que cambien las sesiones (se agrega o quita un
// proyecto), y una sesión del Chat puede pasar a tener nodo ("Ver en el lienzo").
const resyncSessions = () => {
  const sessions = useSessionsStore.getState();
  if (sessions.status === "ready") useCanvasStore.getState().syncSessions(sessions.sessions);
};
useWorkspaceStore.subscribe((state, prev) => {
  if (
    state.assigned !== prev.assigned ||
    state.chatOnly !== prev.chatOnly ||
    state.chatOnlyLoaded !== prev.chatOnlyLoaded
  ) {
    resyncSessions();
  }
});
useSettingsStore.subscribe((state, prev) => {
  if (state.settings.projects !== prev.settings.projects) resyncSessions();
});

// El plan de los agentes (sus hooks) se vuelca en las tareas conectadas a su terminal: al
// cambiar el plan, al conectar una tarea y al abrir el lienzo (pone al día lo que pasó con la
// app cerrada o en otro proyecto). Ver `canvas/agent-plan.ts`.
const appliedPlanSteps = new Map<string, string>();
const syncAgentPlans = () => {
  const s = useCanvasStore.getState();
  if (!s.restored) return;
  const sessions = useSessionsStore.getState().sessions;
  const nodes = applyAgentPlans(s.nodes, s.edges, sessions, appliedPlanSteps);
  if (nodes !== s.nodes) useCanvasStore.setState({ nodes });
};
useSessionsStore.subscribe((state, prev) => {
  if (state.sessions !== prev.sessions) syncAgentPlans();
});
useCanvasStore.subscribe((state, prev) => {
  if (state.edges !== prev.edges || state.restored !== prev.restored) syncAgentPlans();
});
