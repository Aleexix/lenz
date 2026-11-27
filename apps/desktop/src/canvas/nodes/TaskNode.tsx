import type { NodeProps } from "@xyflow/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { alertTaskDone } from "@/agents/alerts";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { TASK_NODE_WIDTH } from "../layout";
import type { TaskNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";
import { TaskBody } from "./TaskBody";

const CELEBRATE_MS = 1400;

/** Chispas que salen del centro al completar la tarea: ángulo, distancia y color. */
const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2;
  const dist = 70 + (i % 3) * 22;
  return {
    dx: `${Math.round(Math.cos(angle) * dist)}px`,
    dy: `${Math.round(Math.sin(angle) * dist)}px`,
    color: ["var(--color-ok)", "var(--color-electric-400)", "var(--color-warn)"][i % 3],
  };
});

export function TaskNode({ id, data, selected }: NodeProps<TaskNodeType>) {
  const t = useT();
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  const done = data.items.filter((i) => i.done).length;
  const complete = data.items.length > 0 && done === data.items.length;
  const [celebrate, setCelebrate] = useState(false);
  const wasComplete = useRef(complete);
  // Para la actividad: el nombre al completarse, sin que cambiarlo vuelva a correr el efecto.
  const doneLabel = useRef({ title: data.title, id });
  doneLabel.current = { title: data.title, id };

  // Solo al pasar de "pendiente" a "hecha" (no al abrir una tarea que ya estaba hecha).
  useEffect(() => {
    const before = wasComplete.current;
    wasComplete.current = complete;
    if (!complete || before) return;
    alertTaskDone(doneLabel.current.title, doneLabel.current.id);
    setCelebrate(true);
    const timer = setTimeout(() => setCelebrate(false), CELEBRATE_MS);
    return () => clearTimeout(timer);
  }, [complete]);

  return (
    <NodeWindow
      id={id}
      kind="task"
      title={data.title}
      selected={selected}
      width={TASK_NODE_WIDTH}
      complete={complete}
      status={
        <StatusChip tone={complete ? "done" : "idle"}>
          {complete ? t.canvas.task.done : t.canvas.task.pending}
        </StatusChip>
      }
      onClose={() => removeNodes([id])}
      closeLabel={t.canvas.task.delete}
    >
      <TaskBody id={id} data={data} />
      {celebrate && (
        <div aria-hidden className="lenz-celebrate pointer-events-none absolute inset-0 rounded-xl">
          {SPARKS.map((spark) => (
            <i
              key={`${spark.dx},${spark.dy}`}
              className="lenz-spark"
              style={
                { "--dx": spark.dx, "--dy": spark.dy, background: spark.color } as CSSProperties
              }
            />
          ))}
          <span className="lenz-celebrate-badge">{t.canvas.task.celebrate}</span>
        </div>
      )}
    </NodeWindow>
  );
}
