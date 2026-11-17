import type { Edge, Node } from "@xyflow/react";
import { t } from "@/i18n/i18n";

export type TerminalNodeData = {
  title: string;
  /** Id de la sesión en el daemon. */
  sessionId: string;
  exited: boolean;
  exitCode: number | null;
};

export type TaskItem = { id: string; text: string; done: boolean };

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

export type SquadNodeData = {
  title: string;
  color: string;
  /** Ids de los nodos que agrupa. El marco se ajusta solo a ellos. */
  members: string[];
  /** Resalta el grupo mientras se arrastra un nodo encima. */
  drop?: boolean;
  /** Pone el cursor en el título al crearlo. */
  editTitle?: boolean;
};

export type TerminalNodeType = Node<TerminalNodeData, "terminal">;
export type TaskNodeType = Node<TaskNodeData, "task">;
export type NoteNodeType = Node<NoteNodeData, "note">;
export type SquadNodeType = Node<SquadNodeData, "squad">;

/** Nodos que se conectan entre sí (los grupos solo los envuelven). */
export type ContentNode = TerminalNodeType | TaskNodeType | NoteNodeType;
export type ContentKind = ContentNode["type"];

/** Unión de todos los nodos del lienzo. */
export type LenzNode = ContentNode | SquadNodeType;

export type FlowEdgeData = {
  /** Texto propio de la conexión. Sin él se muestra el nombre de la relación según los tipos. */
  label?: string;
};

export type FlowEdge = Edge<FlowEdgeData, "flow">;

export const isContent = (node: LenzNode): node is ContentNode => node.type !== "squad";
export const isSquad = (node: LenzNode): node is SquadNodeType => node.type === "squad";
