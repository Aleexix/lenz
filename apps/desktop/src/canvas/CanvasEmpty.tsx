import type { CSSProperties } from "react";
import { hasBackend } from "@/lib/ipc";
import { KIND_ICON } from "./nodes/NodeWindow";
import { KIND_LABEL } from "./relations";
import type { ContentKind } from "./types";

type CanvasEmptyProps = {
  onCreate: (kind: ContentKind) => void;
  onExample: () => void;
};

/** Color de acento de cada tipo, como variable CSS para bordes y brillos. */
const TONE: Record<ContentKind, string> = {
  terminal: "var(--color-electric-400)",
  task: "var(--color-ok)",
  note: "var(--color-warn)",
};

const CARDS: { kind: ContentKind; key: string; hint: string }[] = [
  { kind: "terminal", key: "T", hint: "Un shell o un agente que corre en el daemon" },
  { kind: "task", key: "A", hint: "Algo por hacer, con subtareas y avance" },
  { kind: "note", key: "N", hint: "Contexto, reglas o decisiones para tus agentes" },
];

/**
 * Lienzo vacío: un boceto animado de un flujo (nota → tarea → terminal), las tres formas
 * de empezar y un ejemplo listo. El fondo sigue siendo el lienzo: el doble clic funciona.
 */
export function CanvasEmpty({ onCreate, onExample }: CanvasEmptyProps) {
  const backend = hasBackend();
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden px-4 pb-20">
      {/* Halo suave detrás del contenido. */}
      <div
        aria-hidden
        className="absolute top-1/2 left-1/2 h-[520px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(47,107,240,0.16),transparent_65%)]"
      />

      <div className="relative flex w-full max-w-[720px] flex-col items-center gap-7 text-center">
        <FlowSketch />

        <div className="flex flex-col items-center gap-2">
          <span className="font-mono text-[11px] text-electric-400 uppercase tracking-[0.18em]">
            Lienzo
          </span>
          <h2 className="m-0 font-semibold text-[30px] text-ice leading-tight tracking-[-0.03em]">
            Arma tu primer flujo
          </h2>
          <p className="m-0 max-w-[460px] text-[14px] text-ice/55 leading-relaxed">
            Abre terminales, tareas y notas, conéctalas entre sí y agrúpalas en squads.
          </p>
        </div>

        <div className="pointer-events-auto grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
          {CARDS.map(({ kind, key, hint }) => {
            const Icon = KIND_ICON[kind];
            const disabled = kind === "terminal" && !backend;
            return (
              <button
                key={kind}
                type="button"
                disabled={disabled}
                style={{ "--tone": TONE[kind] } as CSSProperties}
                className="group relative flex cursor-pointer flex-col items-start gap-2.5 rounded-2xl border border-navy-800 bg-navy-900/80 p-4 text-left backdrop-blur-sm transition-[border-color,box-shadow,translate] hover:-translate-y-0.5 hover:border-(--tone) hover:shadow-[0_0_0_3px_color-mix(in_srgb,var(--tone)_18%,transparent),0_16px_40px_rgba(0,0,0,0.45)] focus-visible:border-(--tone) focus-visible:outline-none disabled:cursor-default disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:border-navy-800 disabled:hover:shadow-none motion-reduce:transition-none"
                onClick={() => onCreate(kind)}
              >
                <span className="flex w-full items-center">
                  <span className="grid size-9 place-items-center rounded-[10px] bg-[color-mix(in_srgb,var(--tone)_16%,transparent)] text-(--tone)">
                    <Icon className="size-5" />
                  </span>
                  <kbd className="ml-auto rounded-md border border-navy-800 bg-navy-950 px-1.5 py-0.5 font-mono text-[10.5px] text-ice/45 group-hover:text-ice/70">
                    {key}
                  </kbd>
                </span>
                <span className="font-semibold text-[14.5px] text-ice">
                  Nueva {KIND_LABEL[kind].toLowerCase()}
                </span>
                <span className="text-[12.5px] text-ice/50 leading-snug">
                  {disabled ? "Necesita la app de escritorio (pnpm dev)" : hint}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full border border-electric-400/40 bg-electric-400/10 px-4 py-2 text-[13px] text-electric-400 transition-colors hover:border-electric-400 hover:bg-electric-400/20 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
            onClick={onExample}
          >
            <span aria-hidden>✦</span>
            Empezar con un ejemplo
          </button>
          <p className="m-0 font-mono text-[11px] text-ice/35">
            doble clic en el fondo para crear · arrastra desde el borde de un nodo para conectar
          </p>
        </div>
      </div>
    </div>
  );
}

/** Boceto de tres ventanas conectadas, con la corriente moviéndose por las líneas. */
function FlowSketch() {
  const windows: { kind: ContentKind; x: number; y: number; lines: number[] }[] = [
    { kind: "note", x: 0, y: 34, lines: [70, 52, 62] },
    { kind: "task", x: 200, y: 0, lines: [60, 80, 44] },
    { kind: "terminal", x: 400, y: 44, lines: [84, 56, 70] },
  ];
  const W = 132;
  const H = 86;
  return (
    <div aria-hidden className="relative h-[150px] w-[532px] max-w-full">
      <svg
        aria-hidden="true"
        className="absolute inset-0 overflow-visible"
        width="532"
        height="150"
        viewBox="0 0 532 150"
        fill="none"
      >
        {windows.slice(0, -1).map((a, i) => {
          const b = windows[i + 1];
          if (!b) return null;
          const sx = a.x + W;
          const sy = a.y + H / 2;
          const tx = b.x;
          const ty = b.y + H / 2;
          const c = (tx - sx) / 2;
          const d = `M ${sx} ${sy} C ${sx + c} ${sy}, ${tx - c} ${ty}, ${tx} ${ty}`;
          return (
            <g key={a.kind}>
              <path d={d} stroke="rgba(238,243,253,0.18)" strokeWidth="2" />
              <path
                d={d}
                className="lenz-sketch-flow"
                stroke="var(--color-electric-400)"
                strokeWidth="2"
              />
            </g>
          );
        })}
      </svg>
      {windows.map((w, i) => (
        <div
          key={w.kind}
          className="lenz-sketch-window absolute flex flex-col overflow-hidden rounded-[10px] border border-navy-800 bg-navy-900/90 shadow-[0_12px_30px_rgba(0,0,0,0.4)]"
          style={
            {
              left: w.x,
              top: w.y,
              width: W,
              height: H,
              "--tone": TONE[w.kind],
              animationDelay: `${i * -1.3}s`,
            } as CSSProperties
          }
        >
          <div className="flex items-center gap-1.5 border-navy-800 border-b px-2 py-1.5">
            <span className="size-2.5 rounded-[3px] bg-(--tone)" />
            <span className="font-mono text-[8.5px] text-ice/40 uppercase tracking-[0.08em]">
              {KIND_LABEL[w.kind]}
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-center gap-1.5 px-2">
            {w.lines.map((width, j) => (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: líneas decorativas fijas
                key={j}
                className="block h-1 rounded-full bg-ice/10"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
