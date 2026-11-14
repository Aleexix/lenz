import type { NodeProps } from "@xyflow/react";
import { useCanvasStore } from "@/stores/canvas-store";
import { TASK_NODE_WIDTH } from "../layout";
import type { TaskNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";
import { TaskBody } from "./TaskBody";

export function TaskNode({ id, data, selected }: NodeProps<TaskNodeType>) {
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  const done = data.items.filter((i) => i.done).length;
  const complete = data.items.length > 0 && done === data.items.length;

  return (
    <NodeWindow
      id={id}
      kind="task"
      title={data.title}
      selected={selected}
      width={TASK_NODE_WIDTH}
      status={
        <StatusChip tone={complete ? "done" : "idle"}>
          {complete ? "hecha" : "pendiente"}
        </StatusChip>
      }
      onClose={() => removeNodes([id])}
      closeLabel="Eliminar tarea"
    >
      <TaskBody id={id} data={data} />
    </NodeWindow>
  );
}
