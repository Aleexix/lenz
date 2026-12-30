import type { Edge, Node } from "@xyflow/react";
import { t } from "@/i18n/i18n";

type TerminalNodeData = {
  title: string;
  /** Id de la sesión en el daemon. */
  sessionId: string;
  exited: boolean;
  exitCode: number | null;
  /** De antes de reiniciar el daemon: sin proceso, solo se reanuda o se quita. */
  dormant?: boolean;
  /** Conversación de Claude Code con la que se reanuda (`claude --resume`). */
  conversation?: string | null;
};

export type TaskItem = {
  id: string;
  text: string;
  done: boolean;
  /** Paso del plan del agente del que salió este check (`PlanItem.id`); sin él, es a mano. */
  plan?: string;
};

export type TaskPriority = "high" | "medium" | "low";

export type TaskNodeData = {
  /** Código corto visible, p. ej. `LNZ-3`. */
  code: string;
  title: string;
  /** Detalle de lo que se va a hacer. */
  description: string;
  priority: TaskPriority;
  tags: string[];
  items: TaskItem[];
  /**
   * Columna del tablero (id de `settings.boardColumns`). Sin ella, la tarea va según sus
   * subtareas: todas hechas → `done`, alguna → `doing`, ninguna → `todo`.
   */
  status?: string;
  /**
   * Agente asignado en el tablero (id de un perfil de Proveedores; `""` = sin agente). Sin él,
   * vale el de la terminal conectada a la tarea en el lienzo.
   */
  agent?: string;
  /** Cuándo pasó a Hecho (ms): el tablero muestra los últimos 7 días y archiva las demás. */
  doneAt?: number;
  /**
   * `false`: la tarea vive solo en el tablero (se creó ahí sin pedir ponerla en el lienzo).
   * `true`: se ve en el lienzo aunque su columna la oculte (Laboratorio o Terminado), porque se
   * le lanzó un agente; se quita al cambiarla de columna. Sin él, se ve según su columna.
   */
  onCanvas?: boolean;
  /** `TICKET ID` del ticket de DATA&DPA del que salió la tarea (Integración DPA). */
  dpa?: string;
};

/** Datos de una tarea nueva (o los que faltan en una guardada con una versión anterior). */
export const emptyTask = (code: string): TaskNodeData => ({
  code,
  title: t().canvas.task.defaultTitle,
  description: "",
  priority: "medium",
  tags: [],
  items: [],
});

export type NoteNodeData = {
  text: string;
};

/** Título visible de una nota: su primera línea. */
export const noteTitle = (data: NoteNodeData): string =>
  data.text
    .split("\n")
    .find((line) => line.trim())
    ?.trim() ?? t().canvas.note.defaultTitle;

export type TimerNodeData = {
  /** Para qué es (opcional): "Foco en el login". */
  label: string;
  /** Duración de la cuenta regresiva. */
  durationMs: number;
  /** Cuándo arrancó la vuelta actual, o `null` si está en pausa. Sobrevive a cerrar la app. */
  startedAt: number | null;
  /** Tiempo acumulado de las vueltas anteriores (antes de la última pausa). */
  elapsedMs: number;
};

export const DEFAULT_TIMER_MS = 25 * 60 * 1000;

export const emptyTimer = (): TimerNodeData => ({
  label: "",
  durationMs: DEFAULT_TIMER_MS,
  startedAt: null,
  elapsedMs: 0,
});

/** Tiempo transcurrido de un temporizador en `now`. */
export const timerElapsed = (data: TimerNodeData, now = Date.now()) =>
  data.elapsedMs + (data.startedAt === null ? 0 : Math.max(0, now - data.startedAt));

/** Navegador del agente (ADR 0015). El id del nodo es también el del navegador en el daemon. */
export type BrowserNodeData = {
  title: string;
};

/** `null` = todos los agentes. */
export type MetricsNodeData = { provider: string | null };

export type SquadNodeData = {
  title: string;
  color: string;
  /** Ids de los nodos que agrupa. El marco se ajusta solo a ellos. */
  members: string[];
  /** Resalta el grupo mientras se arrastra un nodo encima. */
  drop?: boolean;
  /** Pone el cursor en el título al crearlo. */
  editTitle?: boolean;
  /**
   * Plegado: solo se ve su nombre y sus nodos se esconden. Guarda el tamaño del marco
   * desplegado, al que vuelve al abrirlo.
   */
  collapsed?: { width: number; height: number };
};

export type TerminalNodeType = Node<TerminalNodeData, "terminal">;
export type TaskNodeType = Node<TaskNodeData, "task">;
export type NoteNodeType = Node<NoteNodeData, "note">;
export type SquadNodeType = Node<SquadNodeData, "squad">;
export type TimerNodeType = Node<TimerNodeData, "timer">;
export type MetricsNodeType = Node<MetricsNodeData, "metrics">;
export type BrowserNodeType = Node<BrowserNodeData, "browser">;

/** Nodos que se conectan entre sí (los grupos solo los envuelven). */
export type ContentNode =
  | TerminalNodeType
  | TaskNodeType
  | NoteNodeType
  | TimerNodeType
  | MetricsNodeType
  | BrowserNodeType;
export type ContentKind = ContentNode["type"];

/** Unión de todos los nodos del lienzo. */
export type LenzNode = ContentNode | SquadNodeType;

type FlowEdgeData = {
  /** Texto propio de la conexión. Sin él se muestra el nombre de la relación según los tipos. */
  label?: string;
};

export type FlowEdge = Edge<FlowEdgeData, "flow">;

/** Título visible de cualquier nodo de contenido. */
export function nodeTitle(node: ContentNode): string {
  const m = t().canvas;
  if (node.type === "note") return noteTitle(node.data);
  if (node.type === "timer") return node.data.label.trim() || m.kinds.timer;
  if (node.type === "metrics") return m.metrics.title;
  return node.data.title;
}

export const isContent = (node: LenzNode): node is ContentNode => node.type !== "squad";
export const isSquad = (node: LenzNode): node is SquadNodeType => node.type === "squad";
