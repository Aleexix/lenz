import type { TaskPriority } from "./types";

/** Nombre, color e intensidad de cada prioridad. */
export const PRIORITY: Record<TaskPriority, { label: string; color: string; level: number }> = {
  high: { label: "Alta", color: "var(--color-err)", level: 3 },
  medium: { label: "Media", color: "var(--color-warn)", level: 2 },
  low: { label: "Baja", color: "var(--color-electric-400)", level: 1 },
};

/** Orden al hacer clic sobre la prioridad. */
export const PRIORITY_ORDER: TaskPriority[] = ["high", "medium", "low"];

const TAG_COLORS = ["#5b9bff", "#4fd1a1", "#f5b94a", "#c792ff", "#ff8fa3", "#7fe0f0"];

/** Color estable para una etiqueta: la misma etiqueta siempre sale del mismo color. */
export function tagColor(tag: string): string {
  let hash = 0;
  for (const ch of tag) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return TAG_COLORS[hash % TAG_COLORS.length] ?? "#5b9bff";
}
