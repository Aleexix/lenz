import { PRIORITY } from "../task-meta";
import type { TaskNodeData, TaskPriority } from "../types";

/** En qué columna va una tarea, según sus subtareas. */
export type TaskState = "doing" | "todo" | "done";

export const TASK_STATES: TaskState[] = ["doing", "todo", "done"];

/**
 * Si la tarea está en una columna del tablero, manda la columna (`done` → hecha, `todo` →
 * pendiente, cualquier otra → en curso). Si no: hecha con todas sus subtareas marcadas, en curso
 * con alguna, pendiente con ninguna (o sin subtareas).
 */
export function taskState(
  data: Pick<TaskNodeData, "items" | "status">,
  doneIds: readonly string[] = ["done"],
): TaskState {
  if (data.status && doneIds.includes(data.status)) return "done";
  if (data.status === "todo") return "todo";
  if (data.status) return "doing";
  const done = data.items.filter((i) => i.done).length;
  if (data.items.length > 0 && done === data.items.length) return "done";
  return done > 0 ? "doing" : "todo";
}

/**
 * ¿La tarea es del lienzo? No lo es si se creó solo para el tablero (`onCanvas: false`) o si
 * está en una columna de laboratorio (`labIds`), salvo que se haya pedido verla (`onCanvas: true`).
 */
export const onCanvas = (
  data: Pick<TaskNodeData, "status" | "onCanvas">,
  labIds: readonly string[] = [],
): boolean =>
  data.onCanvas === true ||
  (data.onCanvas !== false && !(data.status && labIds.includes(data.status)));

/** ¿Se ve en el lienzo? Las terminadas y las que no son del lienzo no, salvo `onCanvas: true`. */
export const shownOnCanvas = (
  data: Pick<TaskNodeData, "items" | "status" | "onCanvas">,
  doneIds: readonly string[],
  labIds: readonly string[],
): boolean =>
  data.onCanvas === true || (taskState(data, doneIds) !== "done" && onCanvas(data, labIds));

export type TaskRow = { id: string; data: TaskNodeData };

export type TaskFilter = { priority: TaskPriority | null; tag: string | null };

/**
 * Las tareas filtradas y repartidas por estado; en cada grupo, la más prioritaria primero y,
 * a igual prioridad, por código.
 */
export function groupTasks(
  tasks: TaskRow[],
  filter: TaskFilter,
  doneIds?: readonly string[],
): Record<TaskState, TaskRow[]> {
  const groups: Record<TaskState, TaskRow[]> = { doing: [], todo: [], done: [] };
  for (const task of tasks) {
    if (filter.priority && task.data.priority !== filter.priority) continue;
    if (filter.tag && !task.data.tags.includes(filter.tag)) continue;
    groups[taskState(task.data, doneIds)].push(task);
  }
  const order = (a: TaskRow, b: TaskRow) =>
    PRIORITY[b.data.priority].level - PRIORITY[a.data.priority].level ||
    a.data.code.localeCompare(b.data.code, undefined, { numeric: true });
  for (const state of TASK_STATES) groups[state].sort(order);
  return groups;
}

/** Etiquetas usadas en las tareas, sin repetir y en orden alfabético. */
export const allTags = (tasks: TaskRow[]) =>
  [...new Set(tasks.flatMap((t) => t.data.tags))].sort((a, b) => a.localeCompare(b));
