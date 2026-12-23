import type { PlanItem, SessionInfo } from "@/lib/ipc";
import type { FlowEdge, LenzNode, TaskItem } from "./types";

/**
 * El plan del agente de cada terminal, volcado en las tareas conectadas a ella en el lienzo
 * (en cualquier sentido de la conexión). Cada paso es un check que se marca cuando el agente lo
 * termina. Los checks escritos a mano no se tocan. Ver ADR 0012.
 *
 * `applied` recuerda qué versión de cada paso ya se volcó en cada tarea (`tarea|paso` → estado y
 * texto). Un paso solo se vuelve a volcar si el agente lo cambió: así, si el usuario borra o
 * desmarca un check, no reaparece con el siguiente aviso. Vive mientras la app está abierta.
 *
 * La tarea que el plan toca queda fija en el lienzo (`onCanvas: true`) aunque se complete: si
 * se le piden más cosas al agente, sigue sumando checks ahí. Se va cuando el usuario la cierra
 * (al cambiarla de columna en el Tablero, `onCanvas` se quita; o al borrarla).
 *
 * Devuelve los mismos `nodes` si no cambió nada.
 */
export function applyAgentPlans(
  nodes: LenzNode[],
  edges: FlowEdge[],
  sessions: SessionInfo[],
  applied: Map<string, string>,
): LenzNode[] {
  const plans = new Map<string, PlanItem[]>();
  for (const s of sessions) if (s.plan && s.plan.length > 0) plans.set(s.id, s.plan);
  if (plans.size === 0) return nodes;
  const byTask = new Map<string, PlanItem[][]>();
  const link = (terminal: string, task: string) => {
    const plan = plans.get(terminal);
    if (plan) byTask.set(task, [...(byTask.get(task) ?? []), plan]);
  };
  for (const e of edges) {
    link(e.source, e.target);
    link(e.target, e.source);
  }
  if (byTask.size === 0) return nodes;
  let changed = false;
  const out = nodes.map((n): LenzNode => {
    if (n.type !== "task") return n;
    const linked = byTask.get(n.id);
    if (!linked) return n;
    const items = linked.reduce((acc, plan) => mergePlan(acc, plan, n.id, applied), n.data.items);
    if (items === n.data.items) return n;
    changed = true;
    return { ...n, data: { ...n.data, items, onCanvas: true } };
  });
  return changed ? out : nodes;
}

/** Los checks de una tarea con los pasos del plan que cambiaron desde la última vez. */
export function mergePlan(
  items: TaskItem[],
  plan: PlanItem[],
  taskId: string,
  applied: Map<string, string>,
): TaskItem[] {
  let next = items;
  for (const step of plan) {
    const key = `${taskId}|${step.id}`;
    const version = `${step.status}|${step.text}`;
    if (applied.get(key) === version) continue;
    applied.set(key, version);
    const index = next.findIndex((item) => item.plan === step.id);
    if (step.status === "deleted") {
      if (index >= 0) next = next.filter((_, i) => i !== index);
      continue;
    }
    const done = step.status === "completed";
    if (index < 0) {
      next = [...next, { id: crypto.randomUUID(), text: step.text, done, plan: step.id }];
      continue;
    }
    const item = next[index];
    if (!item || (item.text === step.text && item.done === done)) continue;
    next = next.map((x, i) => (i === index ? { ...x, text: step.text, done } : x));
  }
  return next;
}
