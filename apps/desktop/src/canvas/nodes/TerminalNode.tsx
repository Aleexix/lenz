import type { NodeProps } from "@xyflow/react";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { TerminalView } from "@/terminal/TerminalView";
import { TERMINAL_NODE_HEIGHT, TERMINAL_NODE_WIDTH } from "../layout";
import type { TerminalNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";

export function TerminalNode({ id, data, selected }: NodeProps<TerminalNodeType>) {
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
  // En modo foco la terminal se muestra allá: nunca dos vistas de la misma sesión a la vez.
  const focused = useCanvasStore((s) => s.focusId === id);

  return (
    <NodeWindow
      id={id}
      kind="terminal"
      title={data.title}
      selected={selected}
      width={TERMINAL_NODE_WIDTH}
      height={TERMINAL_NODE_HEIGHT}
      status={
        data.exited ? (
          <StatusChip tone="done">
            terminó{data.exitCode === null ? "" : ` · ${data.exitCode}`}
          </StatusChip>
        ) : (
          <StatusChip tone="run">corriendo</StatusChip>
        )
      }
      onClose={() => void closeSession(data.sessionId)}
      closeLabel="Cerrar terminal (termina el proceso)"
    >
      {/* nodrag/nowheel/nopan: la terminal recibe mouse y scroll sin mover el lienzo. */}
      <div className="nodrag nowheel nopan min-h-0 flex-1 overflow-hidden rounded-b-xl bg-navy-950 p-2">
        {focused ? (
          <div className="grid h-full place-items-center font-mono text-ice/35 text-xs">
            Abierta en modo foco
          </div>
        ) : (
          <TerminalView
            sessionId={data.sessionId}
            onExit={(code) => markExited(data.sessionId, code)}
          />
        )}
      </div>
    </NodeWindow>
  );
}
