import type { BoardCard } from "@/board/board-model";
import type { TaskNodeData } from "@/canvas/types";
import { t } from "@/i18n/i18n";
import type { DpaTicket } from "@/lib/ipc";
import { freePosition, useCanvasStore, visibleOrigin } from "@/stores/canvas-store";
import { useSettingsStore } from "@/stores/settings-store";

/** La tarea del lienzo que salió de este ticket, si ya existe en el proyecto activo. */
export function dpaTaskOf(code: string): BoardCard | null {
  for (const node of useCanvasStore.getState().nodes) {
    if (node.type === "task" && node.data.dpa === code) return { id: node.id, data: node.data };
  }
  return null;
}

/**
 * La tarea del lienzo de un ticket de DATA&DPA: la que ya había o una nueva, con el resumen como
 * título, en la primera columna de trabajo del Tablero (nunca en Lab). Así el ticket se puede
 * pasar a un agente o ver en el lienzo como cualquier tarea. En BCM no se toca nada.
 */
export async function ensureDpaTask(ticket: DpaTicket): Promise<BoardCard | null> {
  const existing = dpaTaskOf(ticket.code);
  if (existing) return existing;
  const store = useCanvasStore.getState();
  const before = new Set(store.nodes.map((n) => n.id));
  await store.addNode("task", freePosition(store.nodes, visibleOrigin(store.viewport)));
  const created = useCanvasStore
    .getState()
    .nodes.find((n) => n.type === "task" && !before.has(n.id));
  if (!created) return null;
  const columns = useSettingsStore.getState().settings.boardColumns;
  const status = (columns.find((c) => c.icon !== "lab") ?? columns[0])?.id;
  const m = t().board.dpa;
  const data: Partial<TaskNodeData> = {
    title: ticket.summary || m.noSummary,
    description: m.taskDescription(ticket.code, ticket.client),
    dpa: ticket.code,
    ...(status ? { status } : {}),
  };
  useCanvasStore.getState().patchData(created.id, "task", data);
  return dpaTaskOf(ticket.code);
}
