import type { Terminal } from "@xterm/xterm";
import { type NodeProps, useStore, useStoreApi } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { alertAttention } from "@/agents/alerts";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { ScreenPreview } from "@/terminal/ScreenPreview";
import { type ScreenSnapshot, screenSnapshot } from "@/terminal/screen-snapshot";
import { TerminalView } from "@/terminal/TerminalView";
import { TERMINAL_NODE_HEIGHT, TERMINAL_NODE_WIDTH } from "../layout";
import { attachTerminalExtras } from "../terminal-extras";
import { inPool, onScreen, usePoolStore } from "../terminal-pool";
import type { TerminalNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";

/** Sin uso (teclas, mouse, entrada ni salida) durante este tiempo, la terminal se duerme. */
const IDLE_MS = 2 * 60 * 1000;
const IDLE_CHECK_MS = 10 * 1000;

/** Última pantalla (con colores) de cada sesión sin xterm: dormida o con el lienzo alejado. */
const snapshots = new Map<string, ScreenSnapshot>();

export function TerminalNode({ id, data, selected }: NodeProps<TerminalNodeType>) {
  const t = useT();
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
  const showToast = useCanvasStore((s) => s.showToast);
  // En modo foco la terminal se muestra allá: nunca dos vistas de la misma sesión a la vez.
  const focused = useCanvasStore((s) => s.focusId === id);
  const [asleep, setAsleep] = useState(false);
  const lastUse = useRef(Date.now());
  const liveLimit = useSettingsStore((s) => s.settings.liveTerminals);
  const minZoom = useSettingsStore((s) => s.settings.liveMinZoom) / 100;
  const touch = usePoolStore((s) => s.touch);
  const release = usePoolStore((s) => s.release);
  // Fuera del pool: hay otras `liveLimit` terminales visibles usadas más recientemente.
  const pooled = usePoolStore((s) => inPool(s.order, id, liveLimit));
  // Con el lienzo muy alejado, el texto no se lee: basta con la vista previa.
  const zoomedOut = useStore((s) => s.transform[2] < minZoom);
  // Fuera de la pantalla no ocupa lugar en el pool (ARQUITECTURA.md §7.2).
  const visible = useStore((s) => {
    const node = s.nodeLookup.get(id);
    if (!node) return false;
    const { x, y } = node.internals.positionAbsolute;
    const rect = { x, y, width: TERMINAL_NODE_WIDTH, height: TERMINAL_NODE_HEIGHT };
    return onScreen(rect, s.transform, s.width, s.height);
  });
  const live = !asleep && !focused && pooled && !zoomedOut && visible;
  const flow = useStoreApi();
  // Al mover el lienzo o el nodo, la terminal se vuelve a alinear a píxeles físicos (sin re-render).
  const onMove = useCallback(
    (moved: () => void) =>
      flow.subscribe((s, prev) => {
        if (s.transform !== prev.transform || s.nodeLookup.get(id) !== prev.nodeLookup.get(id)) {
          moved();
        }
      }),
    [flow, id],
  );

  // Entra al pool al verse o despertar; sale al dormirse, salir de la pantalla o desmontarse.
  useEffect(() => {
    if (asleep || !visible) return;
    touch(id);
    return () => release(id);
  }, [asleep, visible, id, touch, release]);

  // Dormida = sin xterm ni conexión con el daemon: no gasta memoria, GPU ni CPU.
  // El proceso sigue corriendo en el daemon; al despertar se recupera su pantalla.
  useEffect(() => {
    if (!live) return;
    lastUse.current = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - lastUse.current >= IDLE_MS) setAsleep(true);
    }, IDLE_CHECK_MS);
    return () => clearInterval(timer);
  }, [live]);

  const onReady = useCallback(
    (term: Terminal) => {
      const detach = attachTerminalExtras(term, {
        onActivity: () => {
          const now = Date.now();
          // Usarla la mantiene en el pool (sin avisar al store en cada tecla).
          if (now - lastUse.current > 2000) usePoolStore.getState().touch(id);
          lastUse.current = now;
        },
        notify: showToast,
        onAttention: () => alertAttention(data.sessionId),
      });
      return () => {
        snapshots.set(data.sessionId, screenSnapshot(term));
        detach();
      };
    },
    [id, data.sessionId, showToast],
  );

  const wake = () => {
    lastUse.current = Date.now();
    setAsleep(false);
    touch(id);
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
        asleep || !pooled ? (
          <StatusChip tone="idle">{t.canvas.terminal.idle}</StatusChip>
        ) : data.exited ? (
          <StatusChip tone="done">
            {t.canvas.terminal.exited}
            {data.exitCode === null ? "" : ` · ${data.exitCode}`}
          </StatusChip>
        ) : null
      }
      onClose={() => void closeSession(data.sessionId)}
      closeLabel={t.canvas.terminal.close}
    >
      {/* nodrag/nowheel/nopan: la terminal recibe mouse y scroll sin mover el lienzo. */}
      <div className="lenz-term nodrag nowheel nopan relative min-h-0 flex-1 overflow-hidden rounded-b-xl bg-navy-950 p-2">
        {focused ? (
          <div className="grid h-full place-items-center font-mono text-ice/35 text-xs">
            {t.canvas.terminal.focused}
          </div>
        ) : asleep || !pooled ? (
          <button
            type="button"
            className="group absolute inset-0 border-0 bg-transparent p-0 text-left"
            title={t.canvas.terminal.resumeTitle}
            onClick={wake}
          >
            <ScreenPreview
              screen={snapshots.get(data.sessionId) ?? []}
              className="m-0 h-full overflow-hidden whitespace-pre p-2 font-mono text-[13px] text-[#eef3fd] leading-[1.2] blur-[3px] transition-[filter] group-hover:blur-[2px] motion-reduce:transition-none"
            />
            <span className="absolute inset-0 grid place-items-center bg-navy-950/45">
              <span className="flex flex-col items-center gap-2 rounded-xl border border-electric-400/30 bg-navy-900/90 px-4 py-3 text-center shadow-[0_12px_30px_rgba(0,0,0,0.45)] transition-colors group-hover:border-electric-400">
                <span className="font-semibold text-[13px] text-ice">
                  {t.canvas.terminal.asleep}
                </span>
                <span className="font-mono text-[11px] text-ice/50">
                  {t.canvas.terminal.stillRunning}
                </span>
              </span>
            </span>
          </button>
        ) : zoomedOut ? (
          // Vista previa liviana: la última pantalla, nítida, hasta que se acerque el lienzo.
          <ScreenPreview
            screen={snapshots.get(data.sessionId) ?? []}
            className="m-0 h-full overflow-hidden whitespace-pre p-2 font-mono text-[#eef3fd] text-[13px] leading-[1.2]"
          />
        ) : (
          <TerminalView
            sessionId={data.sessionId}
            onExit={(code) => markExited(data.sessionId, code)}
            onReady={onReady}
            onMove={onMove}
          />
        )}
      </div>
    </NodeWindow>
  );
}
