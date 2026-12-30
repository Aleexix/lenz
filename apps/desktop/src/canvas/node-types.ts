import type { EdgeTypes, NodeTypes } from "@xyflow/react";
import { FlowEdgeView } from "./edges/FlowEdgeView";
import { BrowserNode } from "./nodes/BrowserNode";
import { MetricsNode } from "./nodes/MetricsNode";
import { NoteNode } from "./nodes/NoteNode";
import { SquadNode } from "./nodes/SquadNode";
import { TaskNode } from "./nodes/TaskNode";
import { TerminalNode } from "./nodes/TerminalNode";
import { TimerNode } from "./nodes/TimerNode";

/**
 * Registro de tipos de nodo del lienzo. Para agregar uno nuevo:
 * 1. Crea el componente en `canvas/nodes/`.
 * 2. Regístralo aquí.
 * 3. Agrega su tipo de datos en `canvas/types.ts`.
 */
export const nodeTypes = {
  terminal: TerminalNode,
  task: TaskNode,
  note: NoteNode,
  timer: TimerNode,
  metrics: MetricsNode,
  squad: SquadNode,
  browser: BrowserNode,
} satisfies NodeTypes;

export const edgeTypes = {
  flow: FlowEdgeView,
} satisfies EdgeTypes;
