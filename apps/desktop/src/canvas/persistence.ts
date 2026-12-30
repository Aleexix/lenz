import type { Viewport } from "@xyflow/react";
import {
  type BrowserNodeData,
  emptyTask,
  emptyTimer,
  type FlowEdge,
  isSquad,
  type LenzNode,
  type MetricsNodeData,
  type NoteNodeData,
  type SquadNodeData,
  type TaskNodeData,
  type TimerNodeData,
} from "./types";

/**
 * Formato del lienzo guardado en el daemon (`Request::SaveCanvas`). El daemon lo guarda tal
 * cual; si cambias el formato, sube `VERSION` y haz que `parseCanvas` siga leyendo los viejos.
 * Ver docs/adr/0002-lienzo-en-sqlite.md.
 */
const VERSION = 1;

type SavedNode =
  | { id: string; type: "terminal"; x: number; y: number; width?: number; height?: number }
  | { id: string; type: "task"; x: number; y: number; data: TaskNodeData }
  | { id: string; type: "note"; x: number; y: number; data: NoteNodeData }
  | { id: string; type: "timer"; x: number; y: number; data: TimerNodeData }
  | {
      id: string;
      type: "metrics";
      x: number;
      y: number;
      width?: number;
      height?: number;
      data: MetricsNodeData;
    }
  | {
      id: string;
      type: "browser";
      x: number;
      y: number;
      width?: number;
      height?: number;
      data: BrowserNodeData;
    }
  | {
      id: string;
      type: "squad";
      x: number;
      y: number;
      width: number;
      height: number;
      data: Pick<SquadNodeData, "title" | "color" | "members" | "collapsed">;
    };

type SavedCanvas = {
  version: number;
  nodes: SavedNode[];
  edges: { id: string; source: string; target: string; label?: string }[];
  viewport: Viewport | null;
};

type CanvasSnapshot = { nodes: LenzNode[]; edges: FlowEdge[]; viewport: Viewport | null };

/** Lo que vale la pena guardar: sin selección, arrastre ni estados de la interfaz. */
export function serializeCanvas({ nodes, edges, viewport }: CanvasSnapshot): string {
  const saved: SavedCanvas = {
    version: VERSION,
    nodes: nodes.map((n): SavedNode => {
      const { x, y } = n.position;
      if (isSquad(n)) {
        const { title, color, members, collapsed } = n.data;
        return {
          id: n.id,
          type: "squad",
          x,
          y,
          width: n.width ?? 0,
          height: n.height ?? 0,
          data: collapsed ? { title, color, members, collapsed } : { title, color, members },
        };
      }
      // Las terminales guardan dónde están y su tamaño si se cambió: lo demás lo da la sesión
      // viva del daemon.
      if (n.type === "terminal") {
        return n.width && n.height
          ? { id: n.id, type: "terminal", x, y, width: n.width, height: n.height }
          : { id: n.id, type: "terminal", x, y };
      }
      if (n.type === "task") return { id: n.id, type: "task", x, y, data: n.data };
      if (n.type === "timer") return { id: n.id, type: "timer", x, y, data: n.data };
      if (n.type === "metrics") {
        return n.width && n.height
          ? { id: n.id, type: "metrics", x, y, width: n.width, height: n.height, data: n.data }
          : { id: n.id, type: "metrics", x, y, data: n.data };
      }
      if (n.type === "browser") {
        return n.width && n.height
          ? { id: n.id, type: "browser", x, y, width: n.width, height: n.height, data: n.data }
          : { id: n.id, type: "browser", x, y, data: n.data };
      }
      return { id: n.id, type: "note", x, y, data: n.data };
    }),
    edges: edges.map(({ id, source, target, data }) =>
      data?.label ? { id, source, target, label: data.label } : { id, source, target },
    ),
    viewport,
  };
  return JSON.stringify(saved);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function taskData(raw: unknown): TaskNodeData {
  const d = isRecord(raw) ? raw : {};
  const base = emptyTask(str(d.code, "LNZ-?"));
  const priority = d.priority === "high" || d.priority === "low" ? d.priority : "medium";
  return {
    ...base,
    title: str(d.title, base.title),
    description: str(d.description),
    priority,
    tags: Array.isArray(d.tags) ? d.tags.filter((t): t is string => typeof t === "string") : [],
    items: Array.isArray(d.items)
      ? d.items.filter(isRecord).map((i) => ({
          id: str(i.id, crypto.randomUUID()),
          text: str(i.text),
          done: i.done === true,
          ...(typeof i.plan === "string" && i.plan.length <= 200 ? { plan: i.plan } : {}),
        }))
      : [],
    ...(typeof d.status === "string" && d.status.length > 0 && d.status.length <= 40
      ? { status: d.status }
      : {}),
    ...(typeof d.agent === "string" && d.agent.length <= 64 ? { agent: d.agent } : {}),
    ...(typeof d.doneAt === "number" && Number.isFinite(d.doneAt) ? { doneAt: d.doneAt } : {}),
    ...(typeof d.onCanvas === "boolean" ? { onCanvas: d.onCanvas } : {}),
    ...(typeof d.dpa === "string" && d.dpa.length > 0 && d.dpa.length <= 64 ? { dpa: d.dpa } : {}),
  };
}

function timerData(d: Record<string, unknown>): TimerNodeData {
  const base = emptyTimer();
  const positive = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  return {
    label: str(d.label),
    durationMs: positive(d.durationMs, base.durationMs) || base.durationMs,
    startedAt: typeof d.startedAt === "number" && Number.isFinite(d.startedAt) ? d.startedAt : null,
    elapsedMs: positive(d.elapsedMs, 0),
  };
}

/**
 * Lee un lienzo guardado. Tolera documentos de versiones anteriores o incompletos:
 * lo que no se entiende se descarta y los campos que faltan toman su valor por defecto.
 */
export function parseCanvas(json: string): CanvasSnapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.nodes)) return null;

  const nodes: LenzNode[] = [];
  for (const n of raw.nodes) {
    if (!isRecord(n) || typeof n.id !== "string") continue;
    const position = { x: num(n.x), y: num(n.y) };
    const d = isRecord(n.data) ? n.data : {};
    if (n.type === "terminal") {
      // Datos provisionales: la sincronización con el daemon pone los reales (o quita el nodo).
      nodes.push({
        id: n.id,
        type: "terminal",
        position,
        width: num(n.width) || undefined,
        height: num(n.height) || undefined,
        dragHandle: ".node-drag-handle",
        data: { title: "Terminal", sessionId: n.id, exited: false, exitCode: null },
      });
    } else if (n.type === "task") {
      nodes.push({
        id: n.id,
        type: "task",
        position,
        dragHandle: ".node-drag-handle",
        data: taskData(n.data),
      });
    } else if (n.type === "note") {
      nodes.push({
        id: n.id,
        type: "note",
        position,
        dragHandle: ".node-drag-handle",
        data: { text: str(d.text) },
      });
    } else if (n.type === "timer") {
      nodes.push({
        id: n.id,
        type: "timer",
        position,
        dragHandle: ".node-drag-handle",
        data: timerData(d),
      });
    } else if (n.type === "metrics") {
      nodes.push({
        id: n.id,
        type: "metrics",
        position,
        width: num(n.width) || undefined,
        height: num(n.height) || undefined,
        dragHandle: ".node-drag-handle",
        data: { provider: typeof d.provider === "string" ? d.provider : null },
      });
    } else if (n.type === "browser") {
      nodes.push({
        id: n.id,
        type: "browser",
        position,
        width: num(n.width) || undefined,
        height: num(n.height) || undefined,
        dragHandle: ".node-drag-handle",
        data: { title: str(d.title, "Navegador") },
      });
    } else if (n.type === "squad") {
      nodes.push({
        id: n.id,
        type: "squad",
        position,
        width: num(n.width) || undefined,
        height: num(n.height) || undefined,
        zIndex: -1,
        className: "lenz-squad",
        dragHandle: ".squad-drag-handle",
        data: {
          title: str(d.title, "Squad"),
          color: str(d.color, "#5b9bff"),
          members: Array.isArray(d.members)
            ? d.members.filter((m): m is string => typeof m === "string")
            : [],
          ...(isRecord(d.collapsed) && num(d.collapsed.width) > 0 && num(d.collapsed.height) > 0
            ? { collapsed: { width: num(d.collapsed.width), height: num(d.collapsed.height) } }
            : {}),
        },
      });
    }
  }

  const ids = new Set(nodes.map((n) => n.id));
  const edges: FlowEdge[] = (Array.isArray(raw.edges) ? raw.edges : [])
    .filter(isRecord)
    .filter((e) => ids.has(str(e.source)) && ids.has(str(e.target)))
    .map((e) => ({
      id: str(e.id, crypto.randomUUID()),
      source: str(e.source),
      target: str(e.target),
      type: "flow" as const,
      ...(str(e.label) ? { data: { label: str(e.label) } } : {}),
    }));

  const vp = raw.viewport;
  const viewport =
    isRecord(vp) && typeof vp.zoom === "number" && vp.zoom > 0
      ? { x: num(vp.x), y: num(vp.y), zoom: vp.zoom }
      : null;

  // Los grupos van primero: se dibujan debajo del resto.
  nodes.sort((a, b) => Number(isSquad(b)) - Number(isSquad(a)));
  return { nodes, edges, viewport };
}
