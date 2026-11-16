import type { Terminal } from "@xterm/xterm";
import type { NodeProps } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { TerminalView } from "@/terminal/TerminalView";
import { TERMINAL_NODE_HEIGHT, TERMINAL_NODE_WIDTH } from "../layout";
import { attachTerminalExtras, screenText } from "../terminal-extras";
import type { TerminalNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";

/** Sin uso (teclas, mouse, entrada ni salida) durante este tiempo, la terminal se duerme. */
const IDLE_MS = 2 * 60 * 1000;
const IDLE_CHECK_MS = 10 * 1000;

/** Última pantalla de cada sesión dormida, para mostrarla borrosa mientras descansa. */
const snapshots = new Map<string, string>();

export function TerminalNode({ id, data, selected }: NodeProps<TerminalNodeType>) {
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
  const showToast = useCanvasStore((s) => s.showToast);
  // En modo foco la terminal se muestra allá: nunca dos vistas de la misma sesión a la vez.
  const focused = useCanvasStore((s) => s.focusId === id);
  const [asleep, setAsleep] = useState(false);
  const lastUse = useRef(Date.now());

  // Dormida = sin xterm ni conexión con el daemon: no gasta memoria, GPU ni CPU.
  // El proceso sigue corriendo en el daemon; al despertar se recupera su pantalla.
  useEffect(() => {
    if (asleep || focused) return;
    lastUse.current = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - lastUse.current >= IDLE_MS) setAsleep(true);
    }, IDLE_CHECK_MS);
    return () => clearInterval(timer);
  }, [asleep, focused]);

  const onReady = useCallback(
    (term: Terminal) => {
      const detach = attachTerminalExtras(term, {
        onActivity: () => {
          lastUse.current = Date.now();
        },
        notify: showToast,
      });
      return () => {
        snapshots.set(data.sessionId, screenText(term));
        detach();
      };
    },
    [data.sessionId, showToast],
  );

  const wake = () => {
    lastUse.current = Date.now();
    setAsleep(false);
  };

  return (
    <NodeWindow
      id={id}
      kind="terminal"
      title={data.title}
      selected={selected}
      width={TERMINAL_NODE_WIDTH}
      height={TERMINAL_NODE_HEIGHT}
      status={
        asleep ? (
          <StatusChip tone="idle">en reposo</StatusChip>
        ) : data.exited ? (
          <StatusChip tone="done">
            terminó{data.exitCode === null ? "" : ` · ${data.exitCode}`}
          </StatusChip>
        ) : null
      }
      onClose={() => void closeSession(data.sessionId)}
      closeLabel="Cerrar terminal (termina el proceso)"
    >
      {/* nodrag/nowheel/nopan: la terminal recibe mouse y scroll sin mover el lienzo. */}
      <div className="lenz-term nodrag nowheel nopan relative min-h-0 flex-1 overflow-hidden rounded-b-xl bg-navy-950 p-2">
        {focused ? (
          <div className="grid h-full place-items-center font-mono text-ice/35 text-xs">
            Abierta en modo foco
          </div>
        ) : asleep ? (
          <button
            type="button"
            className="group absolute inset-0 border-0 bg-transparent p-0 text-left"
            title="Clic para reanudar"
            onClick={wake}
          >
            <pre
              aria-hidden
              className="m-0 h-full overflow-hidden whitespace-pre p-2 font-mono text-[13px] text-ice/70 leading-[1.2] blur-[3px] transition-[filter] group-hover:blur-[2px] motion-reduce:transition-none"
            >
              {snapshots.get(data.sessionId) ?? ""}
            </pre>
            <span className="absolute inset-0 grid place-items-center bg-navy-950/45">
              <span className="flex flex-col items-center gap-2 rounded-xl border border-electric-400/30 bg-navy-900/90 px-4 py-3 text-center shadow-[0_12px_30px_rgba(0,0,0,0.45)] transition-colors group-hover:border-electric-400">
                <span className="font-semibold text-[13px] text-ice">En reposo</span>
                <span className="font-mono text-[11px] text-ice/50">
                  sigue corriendo · clic para reanudar
                </span>
              </span>
            </span>
          </button>
        ) : (
          <TerminalView
            sessionId={data.sessionId}
            onExit={(code) => markExited(data.sessionId, code)}
            onReady={onReady}
          />
        )}
      </div>
    </NodeWindow>
  );
}
