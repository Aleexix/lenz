import type { NodeProps } from "@xyflow/react";
import { useEffect, useState } from "react";
import { alertTimerDone } from "@/agents/alerts";
import { PauseIcon, PlayIcon, ResetIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { TIMER_NODE_WIDTH } from "../layout";
import { nodeTitle, type TimerNodeData, type TimerNodeType, timerElapsed } from "../types";
import { NodeWindow } from "./NodeWindow";

/** Duraciones rápidas, en minutos. */
const PRESETS = [5, 15, 25, 45, 60];
const MIN_MINUTES = 1;
const MAX_MINUTES = 180;

/** Si al abrir Lenz el tiempo ya se había acabado hace más que esto, no suena. */
const LATE_ALERT_MS = 15_000;

/** Rayitas de la regla de abajo. */
const TICKS = 48;

/**
 * Monocromo con acento: quieto, el temporizador va en el color del texto; el acento del tema solo
 * aparece mientras corre, y el verde al terminar. Todo sale de los tokens, así sigue al tema y se
 * lee también en modo claro.
 */
const ACCENT = "var(--color-electric-400)";
const INK = "var(--color-ice)";
/** Partes apagadas (pista del anillo, rayitas consumidas). */
const FAINT = "color-mix(in srgb, var(--color-ice) 12%, transparent)";

/** Vueltas que ya avisaron (el cuerpo puede estar a la vez en el nodo y en el foco). */
const alerted = new Set<string>();

export function TimerNode({ id, data, selected }: NodeProps<TimerNodeType>) {
  const t = useT();
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  const done = data.startedAt === null && data.elapsedMs >= data.durationMs;
  return (
    <NodeWindow
      id={id}
      kind="timer"
      title={nodeTitle({ id, type: "timer", position: { x: 0, y: 0 }, data })}
      selected={selected}
      width={TIMER_NODE_WIDTH}
      complete={done}
      onClose={() => removeNodes([id])}
      closeLabel={t.canvas.timer.delete}
    >
      <TimerBody id={id} data={data} />
    </NodeWindow>
  );
}

/** La hora actual, al día cada 250 ms solo mientras `running`. */
function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

/** `5:07`, `25:00`, `1:02:09`. */
function clock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

type TimerBodyProps = {
  id: string;
  data: TimerNodeData;
  /** `big`: dentro del modo foco. */
  size?: "node" | "big";
};

/** Cuenta regresiva: números grandes, un botón con su anillo y una regla que se va vaciando. */
export function TimerBody({ id, data, size = "node" }: TimerBodyProps) {
  const t = useT();
  const m = t.canvas.timer;
  const patchData = useCanvasStore((s) => s.patchData);
  const running = data.startedAt !== null;
  const now = useNow(running);
  const elapsed = timerElapsed(data, now);
  const left = Math.max(0, data.durationMs - elapsed);
  const done = !running && data.elapsedMs >= data.durationMs;
  const idle = !running && elapsed === 0;
  const big = size === "big";
  const minutes = Math.round(data.durationMs / 60_000);

  // Llegó a cero: se detiene y avisa (una vez por vuelta).
  useEffect(() => {
    if (data.startedAt === null) return;
    const finishAt = data.startedAt + data.durationMs - data.elapsedMs;
    if (now < finishAt) return;
    const key = `${id}:${data.startedAt}`;
    patchData(id, "timer", { startedAt: null, elapsedMs: data.durationMs });
    if (alerted.has(key)) return;
    alerted.add(key);
    if (now - finishAt < LATE_ALERT_MS) alertTimerDone(data.label.trim(), id);
  }, [data, id, now, patchData]);

  // Una cuenta terminada vuelve a empezar desde cero.
  const start = () =>
    patchData(id, "timer", { startedAt: Date.now(), elapsedMs: done ? 0 : data.elapsedMs });
  const pause = () => patchData(id, "timer", { startedAt: null, elapsedMs: elapsed });
  const reset = () => patchData(id, "timer", { startedAt: null, elapsedMs: 0 });
  const setMinutes = (min: number) =>
    patchData(id, "timer", {
      durationMs: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, min)) * 60_000,
      startedAt: null,
      elapsedMs: 0,
    });

  const remaining = data.durationMs > 0 ? left / data.durationMs : 0;
  const paused = !running && !idle && !done;
  const color = done ? "var(--color-ok)" : running ? ACCENT : INK;
  const endsAt = new Intl.DateTimeFormat(t.locale, { hour: "2-digit", minute: "2-digit" }).format(
    now + left,
  );
  const caption = done ? m.done : running ? m.endsAt(endsAt) : idle ? m.ready(minutes) : m.paused;

  // Botón redondo con el anillo de lo que queda.
  const button = big ? 88 : 64;
  const stroke = big ? 4 : 3;
  const r = (button - stroke) / 2;
  const length = 2 * Math.PI * r;

  return (
    <div className={`flex flex-col ${big ? "gap-6 p-10" : "gap-3 px-4 pt-3 pb-4"}`}>
      <input
        className={`nodrag w-full border-0 border-transparent border-b bg-transparent font-medium text-ice outline-none transition-colors focus:border-electric-400 motion-reduce:transition-none placeholder:font-normal placeholder:text-ice/60 ${big ? "text-lg" : "text-sm"}`}
        placeholder={m.labelPlaceholder}
        aria-label={m.label}
        value={data.label}
        maxLength={60}
        onChange={(e) => patchData(id, "timer", { label: e.target.value })}
      />

      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className={`font-light font-mono tabular-nums leading-none tracking-[-0.04em] transition-[color,opacity,text-shadow] duration-300 motion-reduce:transition-none ${big ? "text-[104px]" : "text-[58px]"} ${paused ? "opacity-55" : ""}`}
            style={{
              color: done ? "var(--color-ok)" : running ? ACCENT : INK,
              textShadow: running
                ? "0 0 28px color-mix(in srgb, var(--color-electric-400) 35%, transparent)"
                : undefined,
            }}
          >
            {clock(left)}
          </span>
          <span
            className={`mt-2 flex items-center gap-1.5 ${big ? "text-sm" : "text-xs"} tabular-nums ${done ? "text-ok" : "text-ice/60"}`}
          >
            {/* Estado de un vistazo: punto de acento corriendo, hueco en pausa, verde al terminar. */}
            {!idle && (
              <span
                aria-hidden
                className={`size-1.5 flex-none rounded-full ${
                  done ? "bg-ok" : running ? "bg-electric-400" : "border border-ice/50"
                }`}
              />
            )}
            {caption}
          </span>
        </div>

        <button
          type="button"
          aria-label={running ? m.pause : idle || done ? m.start : m.resume}
          title={running ? m.pause : idle || done ? m.start : m.resume}
          className="nodrag group relative grid flex-none place-items-center rounded-full border-0 bg-transparent p-0"
          style={{ width: button, height: button }}
          onClick={running ? pause : start}
        >
          <svg
            width={button}
            height={button}
            viewBox={`0 0 ${button} ${button}`}
            className="-rotate-90 absolute inset-0"
            aria-hidden="true"
          >
            <circle
              cx={button / 2}
              cy={button / 2}
              r={r}
              fill="none"
              stroke={FAINT}
              strokeWidth={stroke}
            />
            <circle
              cx={button / 2}
              cy={button / 2}
              r={r}
              fill="none"
              stroke={color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={length}
              strokeDashoffset={length * (1 - (done ? 1 : remaining))}
              className="transition-[stroke-dashoffset,stroke] duration-300 ease-linear motion-reduce:transition-none"
            />
          </svg>
          <span
            className="grid place-items-center rounded-full text-navy-975 transition-[scale,background-color] duration-150 group-hover:scale-105 group-active:scale-95 motion-reduce:transition-none"
            style={{ width: button - 16, height: button - 16, background: color }}
          >
            {running ? (
              <PauseIcon className={big ? "size-7" : "size-5"} />
            ) : (
              <PlayIcon className={`${big ? "size-7" : "size-5"} translate-x-[1px]`} />
            )}
          </span>
        </button>
      </div>

      {/* Regla: cada rayita es un pedazo del tiempo; se apagan de derecha a izquierda. */}
      <div aria-hidden className={`flex items-end justify-between ${big ? "h-6" : "h-4"}`}>
        {Array.from({ length: TICKS }, (_, i) => {
          const lit = done ? true : (i + 0.5) / TICKS <= remaining;
          const major = i % 6 === 0;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: rayitas fijas
              key={i}
              className="w-[2px] rounded-full transition-[background-color,opacity] duration-300 motion-reduce:transition-none"
              style={{
                height: major ? "100%" : "55%",
                background: lit ? color : FAINT,
                // Quieto, la regla va más tenue: el foco es el número.
                opacity: lit ? (major ? 1 : 0.7) * (running || done ? 1 : 0.5) : 1,
              }}
            />
          );
        })}
      </div>

      <div className="nodrag flex items-center gap-1">
        {idle ? (
          <>
            {PRESETS.map((min) => (
              <button
                key={min}
                type="button"
                aria-pressed={minutes === min}
                className={`whitespace-nowrap rounded-full border px-1.5 py-0.5 font-mono text-caption tabular-nums transition-colors motion-reduce:transition-none ${
                  minutes === min
                    ? "border-electric-400/60 bg-electric-400/10 text-electric-400"
                    : "border-navy-800 bg-transparent text-ice/60 hover:text-ice"
                }`}
                onClick={() => setMinutes(min)}
              >
                {m.minutes(min)}
              </button>
            ))}
            <span className="ml-auto flex gap-1">
              <StepButton label={m.less} onClick={() => setMinutes(minutes - 1)}>
                −
              </StepButton>
              <StepButton label={m.more} onClick={() => setMinutes(minutes + 1)}>
                +
              </StepButton>
            </span>
          </>
        ) : (
          <button
            type="button"
            className="ml-auto flex items-center gap-1.5 rounded-full border border-navy-800 bg-transparent px-2.5 py-1 text-xs text-ice/60 transition-colors hover:text-ice motion-reduce:transition-none"
            onClick={reset}
          >
            <ResetIcon className="size-3" />
            {m.reset}
          </button>
        )}
      </div>
    </div>
  );
}

function StepButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="grid size-6 place-items-center rounded-full border border-navy-800 bg-transparent font-mono text-sm text-ice/60 leading-none transition-colors hover:border-electric-400/60 hover:text-electric-400 motion-reduce:transition-none"
      onClick={onClick}
    >
      {children}
    </button>
  );
}
