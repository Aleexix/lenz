import {
  CircleAlert,
  CircleCheck,
  CircleX,
  GitCommitHorizontal,
  Power,
  Timer,
  Upload,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useT } from "@/i18n/i18n";
import { type ActivityKind, useActivityStore } from "@/stores/activity-store";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSettingsStore } from "@/stores/settings-store";
import { PanelFrame } from "./PanelFrame";

/** Cada cuánto se reescriben los "hace 2 min". */
const TICK_MS = 30_000;

const ICON_CLASS = "size-[14px] flex-none";

/** Cada tipo con su forma y color (se distingue sin depender solo del color). */
const KIND_ICON: Record<ActivityKind, ReactNode> = {
  needsInput: <CircleAlert aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-warn`} />,
  agentDone: <CircleCheck aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-ok`} />,
  exited: <Power aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-ice/50`} />,
  failed: <CircleX aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-err`} />,
  taskDone: <CircleCheck aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-ok`} />,
  timerDone: <Timer aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-[#7fe0f0]`} />,
  commit: (
    <GitCommitHorizontal
      aria-hidden
      strokeWidth={2.25}
      className={`${ICON_CLASS} text-electric-400`}
    />
  ),
  push: <Upload aria-hidden strokeWidth={2.25} className={`${ICON_CLASS} text-electric-400`} />,
};

/** "hace 3 min", "hace 2 h"… en el idioma de la app. */
export function relativeTime(at: number, now: number, language: string, justNow: string) {
  const seconds = Math.round((now - at) / 1000);
  if (seconds < 45) return justNow;
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return format.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return format.format(-hours, "hour");
  return format.format(-Math.round(hours / 24), "day");
}

/**
 * Lo que pasó mientras trabajabas: agentes que te necesitan o terminaron, procesos cerrados,
 * tareas completas, temporizadores, commits y push. El clic lleva al nodo, si sigue en el lienzo.
 */
export function ActivityPanel({ onHide }: { onHide: () => void }) {
  const m = useT();
  const t = m.canvas.activityPanel;
  const language = useSettingsStore((s) => s.settings.language);
  const entries = useActivityStore((s) => s.entries);
  const clear = useActivityStore((s) => s.clear);
  const reveal = useCanvasStore((s) => s.reveal);
  // Solo los ids: mover nodos no vuelve a pintar el panel.
  const nodeIds = useCanvasStore(useShallow((s) => s.nodes.map((n) => n.id)));
  const [now, setNow] = useState(() => Date.now());

  // Con el panel abierto, todo lo que llega ya se está viendo.
  useEffect(() => {
    if (entries[0]) useActivityStore.getState().markSeen();
  }, [entries]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const onCanvas = new Set(nodeIds);

  return (
    <PanelFrame
      title={t.title}
      hideLabel={t.hide}
      onHide={onHide}
      actions={
        entries.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className="flex-none cursor-pointer rounded border-0 bg-transparent px-1.5 py-0.5 text-caption text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
          >
            {t.clear}
          </button>
        )
      }
    >
      {entries.length === 0 ? (
        <p className="m-0 p-4 text-center text-ice/60 text-xs leading-relaxed">{t.empty}</p>
      ) : (
        <ol className="m-0 min-h-0 flex-1 list-none overflow-y-auto px-1 py-1 [scrollbar-width:thin]">
          {entries.map((entry) => {
            const text = t.kinds[entry.kind](entry.label);
            const when = relativeTime(entry.at, Math.max(now, entry.at), language, t.now);
            const content = (
              <>
                <span className="mt-px">{KIND_ICON[entry.kind]}</span>
                <span className="min-w-0 flex-1 leading-snug">{text}</span>
                <time
                  dateTime={new Date(entry.at).toISOString()}
                  className="flex-none text-caption text-ice/40"
                >
                  {when}
                </time>
              </>
            );
            const base = "flex w-full items-start gap-2 rounded px-2 py-1.5 text-body text-ice/85";
            const target = entry.nodeId && onCanvas.has(entry.nodeId) ? entry.nodeId : null;
            return (
              <li key={entry.id}>
                {target ? (
                  <button
                    type="button"
                    onClick={() => reveal(target)}
                    className={`${base} cursor-pointer border-0 bg-transparent text-left hover:bg-ice/[0.06] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400`}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={base}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </PanelFrame>
  );
}
