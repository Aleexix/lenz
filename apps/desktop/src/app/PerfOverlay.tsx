import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { useT } from "@/i18n/i18n";
import { type PerfSample, subscribePerf } from "@/lib/perf-monitor";
import { usePerfStore } from "@/stores/perf-store";

type Level = "ok" | "warn" | "err";
const tone: Record<Level, string> = { ok: "text-ok", warn: "text-warn", err: "text-err" };

/** Umbrales: por encima de 50 fps se siente fluido; por debajo de 30, se traba. */
const fpsLevel = (fps: number): Level => (fps >= 50 ? "ok" : fps >= 30 ? "warn" : "err");
const frameLevel = (ms: number): Level => (ms <= 34 ? "ok" : ms <= 100 ? "warn" : "err");
const tasksLevel = (n: number): Level => (n === 0 ? "ok" : n <= 3 ? "warn" : "err");

/**
 * Medidor de rendimiento flotante, abajo a la izquierda, por encima de todo. Se enciende desde
 * Ajustes > Acerca de y se puede dejar abierto mientras se usa la terminal o el lienzo.
 */
export function PerfOverlay() {
  const open = usePerfStore((s) => s.open);
  if (!open) return null;
  return <PerfPanel />;
}

function PerfPanel() {
  const t = useT().perf;
  const [sample, setSample] = useState<PerfSample | null>(null);
  useEffect(() => subscribePerf(setSample), []);

  const na = t.unavailable;
  return (
    <div
      role="status"
      aria-label={t.title}
      className="fixed bottom-3 left-3 z-[var(--z-toast)] w-52 rounded-xl border border-navy-800 bg-navy-900/95 p-2.5 text-caption text-ice shadow-pop"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-medium text-ice/70">{t.title}</span>
        <IconButton label={t.close} onClick={() => usePerfStore.getState().setOpen(false)}>
          <X aria-hidden="true" className="size-3.5" />
        </IconButton>
      </div>
      <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        <dt className="text-ice/60">{t.fps}</dt>
        <dd
          className={`m-0 text-right font-mono tabular-nums ${sample ? tone[fpsLevel(sample.fps)] : ""}`}
        >
          {sample ? sample.fps : "…"}
        </dd>
        <dt className="text-ice/60">{t.worstFrame}</dt>
        <dd
          className={`m-0 text-right font-mono tabular-nums ${sample ? tone[frameLevel(sample.worstFrame)] : ""}`}
        >
          {sample ? `${sample.worstFrame} ms` : "…"}
        </dd>
        <dt className="text-ice/60">{t.longTasks}</dt>
        <dd
          className={`m-0 text-right font-mono tabular-nums ${sample?.longTasks != null ? tone[tasksLevel(sample.longTasks)] : ""}`}
        >
          {!sample
            ? "…"
            : sample.longTasks === null
              ? na
              : sample.longTasks === 0
                ? "0"
                : `${sample.longTasks} · ${sample.longestTask} ms`}
        </dd>
        <dt className="text-ice/60">{t.memory}</dt>
        <dd className="m-0 text-right font-mono tabular-nums">
          {!sample ? "…" : sample.heapMb === null ? na : `${sample.heapMb} MB`}
        </dd>
      </dl>
    </div>
  );
}
