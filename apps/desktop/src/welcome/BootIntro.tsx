import { useEffect, useMemo, useRef, useState } from "react";
import { playChime } from "@/agents/alerts";
import sharkArt from "@/ascii/art/shark.txt?raw";
import { useT } from "@/i18n/i18n";
import {
  type AgentFound,
  bootLines,
  decodeArt,
  decodeThresholds,
  scheduleLines,
  type Tone,
  visibleSegments,
} from "./boot-log";

const ART = sharkArt.replace(/\s+$/, "").split("\n");
const ART_COLS = Math.max(...ART.map((row) => row.length));

/** El tiburón empieza a descifrarse un poco antes de que termine el log, y tarda esto. */
const DECODE_LEAD_MS = 500;
const DECODE_MS = 1100;
/** El descifrado termina cuando el avance pasa 1 + el margen de `decodeArt`. */
const DECODE_END = 1.18;
/** Después del tono, cuánto falta para invitar a avanzar. */
const HINT_DELAY_MS = 400;

const TONES: Record<Tone, string> = {
  plain: "",
  accent: "text-electric-400",
  ok: "text-ok",
  muted: "text-ice/45",
};

type BootIntroProps = {
  agents: readonly AgentFound[];
  reduced: boolean;
  onDone: () => void;
};

/**
 * Animación de entrada: un log de arranque con los agentes que Lenz encontró en el equipo y el
 * tiburón en ASCII que se descifra de arriba abajo. Al final suena un tono corto y se espera a
 * que el usuario toque la pantalla (o Enter / espacio) para pasar a la configuración.
 */
export function BootIntro({ agents, reduced, onDone }: BootIntroProps) {
  const t = useT();
  const { chars, end, lineCount } = useMemo(() => {
    const lines = bootLines(agents, t.welcome.boot);
    return { ...scheduleLines(lines), lineCount: lines.length };
  }, [agents, t.welcome.boot]);
  const thresholds = useMemo(() => decodeThresholds(ART), []);
  const [elapsed, setElapsed] = useState(reduced ? Number.POSITIVE_INFINITY : 0);
  const finish = useRef(onDone);

  useEffect(() => {
    finish.current = onDone;
  }, [onDone]);

  const decodeStart = end - DECODE_LEAD_MS;
  const artDone = decodeStart + DECODE_END * DECODE_MS;

  const ready = elapsed >= artDone + HINT_DELAY_MS;

  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    let chimed = false;
    const start = performance.now();
    const tick = (now: number) => {
      const e = now - start;
      setElapsed(e);
      if (!chimed && e >= artDone) {
        chimed = true;
        playChime();
      }
      if (e < artDone + HINT_DELAY_MS) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced, artDone]);

  // Terminada la animación, cualquier toque o Enter / espacio avanza.
  useEffect(() => {
    if (!ready) return;
    const advance = () => finish.current();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      advance();
    };
    window.addEventListener("pointerdown", advance);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", advance);
      window.removeEventListener("keydown", onKey);
    };
  }, [ready]);

  const segments = visibleSegments(chars, elapsed);
  const progress = (elapsed - decodeStart) / DECODE_MS;
  const art =
    progress >= DECODE_END ? ART.join("\n") : decodeArt(ART, thresholds, Math.max(0, progress));
  const typing = elapsed < end + 600;
  const showLockup = elapsed >= end;

  let offset = 0;
  return (
    <div className="grid w-full max-w-[780px] grid-cols-[minmax(0,1fr)_auto] items-start gap-x-12 gap-y-8 px-8 max-[720px]:grid-cols-1 max-[720px]:justify-items-center">
      <pre
        aria-hidden="true"
        className="m-0 whitespace-pre font-mono text-[13px] text-ice/80 leading-[1.6]"
        style={{ minHeight: `${lineCount * 1.6}em` }}
      >
        {segments.map((s) => {
          const key = offset;
          offset += s.text.length;
          return (
            <span key={key} className={TONES[s.tone]}>
              {s.text}
            </span>
          );
        })}
        {typing && (
          <span className="animate-[lenz-blink_1s_steps(1)_infinite] text-electric-400 motion-reduce:animate-none">
            ▌
          </span>
        )}
      </pre>
      <div className="flex flex-col items-center gap-6">
        <pre
          aria-hidden="true"
          className="m-0 whitespace-pre font-mono text-[11px] text-ice leading-none [text-shadow:0_0_10px_color-mix(in_srgb,var(--color-electric-400)_45%,transparent)]"
          style={{ minWidth: `${ART_COLS}ch`, minHeight: `${ART.length}em` }}
        >
          {art}
        </pre>
        <div
          className={`flex flex-col items-center gap-1.5 transition-[opacity,translate] duration-700 motion-reduce:transition-none ${showLockup ? "opacity-100" : "translate-y-2 opacity-0"}`}
        >
          <span className="font-semibold text-[44px] text-ice leading-none tracking-[-0.055em]">
            Lenz
          </span>
          <span className="text-body text-ice/70">{t.home.tagline}</span>
        </div>
      </div>
      {ready && (
        <p
          role="status"
          className="fixed inset-x-0 bottom-16 m-0 animate-[lenz-fade-in_0.6s_ease-out] text-center text-ice/70 text-sm motion-reduce:animate-none"
        >
          <span className="inline-block animate-pulse motion-reduce:animate-none">
            {t.welcome.tapToContinue}
          </span>
        </p>
      )}
    </div>
  );
}
