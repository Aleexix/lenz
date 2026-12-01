import type { Terminal } from "@xterm/xterm";
import {
  type ControlPosition,
  type NodeProps,
  NodeResizeControl,
  ResizeControlVariant,
  useStore,
  useStoreApi,
} from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { alertAttention } from "@/agents/alerts";
import { useT } from "@/i18n/i18n";
import { resumeTerminal, useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { showToast } from "@/stores/toast-store";
import { ResumeCard } from "@/terminal/ResumeCard";
import { ScreenPreview } from "@/terminal/ScreenPreview";
import { type ScreenSnapshot, screenSnapshot } from "@/terminal/screen-snapshot";
import { TerminalView } from "@/terminal/TerminalView";
import { attachTerminalExtras } from "@/terminal/terminal-extras";
import {
  TERMINAL_MIN_HEIGHT,
  TERMINAL_MIN_WIDTH,
  TERMINAL_NODE_HEIGHT,
  TERMINAL_NODE_WIDTH,
} from "../layout";
import { inPool, onScreen, usePoolStore } from "../terminal-pool";
import type { TerminalNodeType } from "../types";
import { useTerminalIdentity } from "../use-terminal-identity";
import { NodeWindow, StatusChip } from "./NodeWindow";

/** Sin uso (teclas, mouse, entrada ni salida) durante este tiempo, la terminal se duerme. */
const IDLE_MS = 2 * 60 * 1000;
const IDLE_CHECK_MS = 10 * 1000;

/** Bordes y esquinas desde donde se cambia el tamaño; xterm se reajusta solo (ResizeObserver). */
const SIDES: ControlPosition[] = ["top", "right", "bottom", "left"];
const CORNERS: ControlPosition[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
const RESIZE_LIMITS = { minWidth: TERMINAL_MIN_WIDTH, minHeight: TERMINAL_MIN_HEIGHT };

/** Última pantalla (con colores) de cada sesión sin xterm: dormida o con el lienzo alejado. */
const snapshots = new Map<string, ScreenSnapshot>();

export function TerminalNode({ id, data, selected, dragging }: NodeProps<TerminalNodeType>) {
  const t = useT();
  // Logo y nombre del agente que corre (como en las pestañas de la vista Terminal).
  const identity = useTerminalIdentity(data.sessionId, data.title);
  // El tamaño elegido por el usuario (o el de siempre). No el `width` de las props: ese es el
  // medido, que vale 0 antes de la primera medición y encogería el nodo.
  const width = useStore((s) => s.nodeLookup.get(id)?.width) ?? TERMINAL_NODE_WIDTH;
  const height = useStore((s) => s.nodeLookup.get(id)?.height) ?? TERMINAL_NODE_HEIGHT;
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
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
  // Todavía no pidió lugar (recién montada o volviendo a la vista): no es que el pool la haya
  // sacado. Mientras tanto se ve su última pantalla, nítida, sin la tarjeta de "en reposo".
  const queued = usePoolStore((s) => s.order.includes(id));
  const evicted = queued && !pooled;
  // Con el lienzo muy alejado, el texto no se lee: basta con la vista previa.
  const zoomedOut = useStore((s) => s.transform[2] < minZoom);
  // Fuera de la pantalla no ocupa lugar en el pool (ARQUITECTURA.md §7.2).
  const visible = useStore((s) => {
    const node = s.nodeLookup.get(id);
    if (!node) return false;
    const { x, y } = node.internals.positionAbsolute;
    const rect = {
      x,
      y,
      width: node.width ?? TERMINAL_NODE_WIDTH,
      height: node.height ?? TERMINAL_NODE_HEIGHT,
    };
    return onScreen(rect, s.transform, s.width, s.height);
  });
  // Dormida (de antes de reiniciar el daemon): no hay proceso al que conectarse.
  const dormant = !!data.dormant;
  // Una conversación de Claude que ya no corre: se ofrece reanudarla, como en la vista Terminal.
  const resumable = (data.exited && !!data.conversation) || !!data.dormant;
  const live = !dormant && !asleep && !focused && pooled && !zoomedOut && visible;
  // Zoom del lienzo ya quieto (el de `settleViewport`): la terminal se dibuja a esa escala y el
  // nodo la deshace, así se ve nítida a cualquier zoom (terminal/render-scale.ts).
  const settledZoom = useCanvasStore((s) => s.viewport?.zoom ?? 1);
  const renderScale = Math.abs(settledZoom - 1) < 0.01 ? 1 : Math.round(settledZoom * 100) / 100;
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
    if (asleep || !visible || dormant) return;
    touch(id);
    return () => release(id);
  }, [asleep, visible, dormant, id, touch, release]);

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
    [id, data.sessionId],
  );

  const wake = () => {
    lastUse.current = Date.now();
    setAsleep(false);
    touch(id);
  };

  return (
    <>
      <NodeWindow
        id={id}
        kind="terminal"
        provider={identity.provider}
        title={identity.title}
        selected={selected}
        width={width}
        height={height}
        status={
          dormant ? (
            <StatusChip tone="idle">{t.canvas.terminal.dormant}</StatusChip>
          ) : asleep || evicted ? (
            <StatusChip tone="idle">{t.canvas.terminal.idle}</StatusChip>
          ) : data.exited ? (
            <StatusChip tone="done">
              {t.canvas.terminal.exited}
              {data.exitCode === null ? "" : ` · ${data.exitCode}`}
            </StatusChip>
          ) : null
        }
        onClose={() => void closeSession(data.sessionId)}
        closeLabel={dormant ? t.canvas.terminal.forget : t.canvas.terminal.close}
        overlay={
          <>
            {SIDES.map((side) => (
              <NodeResizeControl
                key={side}
                position={side}
                variant={ResizeControlVariant.Line}
                className="lenz-node-edge"
                {...RESIZE_LIMITS}
              />
            ))}
            {CORNERS.map((corner) => (
              <NodeResizeControl
                key={corner}
                position={corner}
                className="lenz-node-corner"
                style={{ background: "transparent", border: "none" }}
                {...RESIZE_LIMITS}
              >
                {corner === "bottom-right" && (
                  <svg viewBox="0 0 12 12" className="lenz-node-grip size-full" aria-hidden="true">
                    <path d="M11 4 4 11M11 8 8 11" />
                  </svg>
                )}
              </NodeResizeControl>
            ))}
          </>
        }
      >
        {/* nodrag/nowheel/nopan: la terminal recibe mouse y scroll sin mover el lienzo. */}
        <div className="lenz-term nodrag nowheel nopan relative min-h-0 flex-1 overflow-hidden rounded-b-xl bg-navy-950 p-2">
          {resumable && !focused && (
            <ResumeCard
              dormant={dormant}
              claude={!!data.conversation}
              onResume={() => void resumeTerminal(data.sessionId)}
            />
          )}
          {dormant ? (
            // La última pantalla que guardó el daemon, quieta (solo si se ve: no gasta en el resto).
            visible && !zoomedOut ? (
              <TerminalView sessionId={data.sessionId} frozen gpu={false} />
            ) : null
          ) : focused ? (
            <div className="grid h-full place-items-center text-ice/60 text-xs">
              {t.canvas.terminal.focused}
            </div>
          ) : asleep || evicted ? (
            <button
              type="button"
              className="group absolute inset-0 border-0 bg-transparent p-0 text-left"
              title={t.canvas.terminal.resumeTitle}
              onClick={wake}
            >
              <ScreenPreview
                screen={snapshots.get(data.sessionId) ?? []}
                className="m-0 h-full overflow-hidden whitespace-pre p-2 font-mono text-body text-ice leading-[1.2] blur-[3px] transition-[filter] group-hover:blur-[2px] motion-reduce:transition-none"
              />
              <span className="absolute inset-0 grid place-items-center bg-navy-950/45">
                <span className="flex flex-col items-center gap-2 rounded-xl border border-electric-400/30 bg-navy-900/90 px-4 py-3 text-center shadow-card transition-colors group-hover:border-electric-400">
                  <span className="font-semibold text-body text-ice">
                    {t.canvas.terminal.asleep}
                  </span>
                  <span className="text-caption text-ice/60">{t.canvas.terminal.stillRunning}</span>
                </span>
              </span>
            </button>
          ) : zoomedOut || !pooled ? (
            // Vista previa liviana: la última pantalla, nítida, hasta que se acerque el lienzo.
            <ScreenPreview
              screen={snapshots.get(data.sessionId) ?? []}
              className="m-0 h-full overflow-hidden whitespace-pre p-2 font-mono text-ice text-body leading-[1.2]"
            />
          ) : (
            <div
              className="h-full w-full"
              style={
                renderScale === 1
                  ? undefined
                  : {
                      width: `${renderScale * 100}%`,
                      height: `${renderScale * 100}%`,
                      transform: `scale(${1 / renderScale})`,
                      transformOrigin: "0 0",
                    }
              }
            >
              <TerminalView
                sessionId={data.sessionId}
                onExit={(code) => markExited(data.sessionId, code)}
                onReady={onReady}
                onMove={onMove}
                renderScale={renderScale}
              />
            </div>
          )}
        </div>
      </NodeWindow>
      {/* Fuera del marco: el marco se vuelve transparente al arrastrar, el aviso no. */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="font-semibold text-[15px] text-ice [text-shadow:0_2px_12px_rgba(0,0,0,0.9)]">
            {t.canvas.terminal.dropHint}
          </span>
        </div>
      )}
    </>
  );
}
