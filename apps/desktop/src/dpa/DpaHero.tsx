import type { ReactNode } from "react";
import { useT } from "@/i18n/i18n";

type DpaHeroProps = {
  /** Estado de la conexión, al lado del título. */
  status: ReactNode;
};

/**
 * Portada de la Integración DPA: el texto a la izquierda y, a la derecha, el dibujo del flujo
 * (BCM → robot → Tablero) animado. Las animaciones están en `styles.css` (`lenz-dpa-*`) y se
 * apagan con `prefers-reduced-motion`.
 */
export function DpaHero({ status }: DpaHeroProps) {
  const t = useT();
  const d = t.settings.dpa;
  return (
    <section className="lenz-dpa-dots mb-5 flex flex-wrap items-center gap-5 overflow-hidden rounded-2xl border border-navy-800 bg-navy-975 px-7 py-6">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
        <span className="font-mono text-caption text-electric-400 uppercase tracking-[0.12em]">
          {d.eyebrow}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="m-0 font-bold text-[30px] leading-[1.1] tracking-[-0.03em]">
            {d.heroTitle}
          </h2>
          {status}
        </div>
        <p className="m-0 max-w-[380px] text-body text-ice/70 leading-relaxed">{d.heroText}</p>
      </div>
      <FlowArt label={d.heroArt} board={t.board.title} />
    </section>
  );
}

/** BCM (una base) → el robot automatizador → el Tablero, con los tickets en sus columnas. */
function FlowArt({ label, board }: { label: string; board: string }) {
  return (
    <svg
      viewBox="0 0 330 170"
      width="300"
      height="155"
      role="img"
      aria-label={label}
      className="flex-none"
    >
      <g fill="none" stroke="color-mix(in srgb, var(--color-ice) 55%, transparent)" strokeWidth="2">
        <ellipse cx="46" cy="52" rx="30" ry="9" fill="var(--color-navy-900)" />
        <path d="M16 52v58c0 5 13.4 9 30 9s30-4 30-9V52" />
        <path d="M16 81c0 5 13.4 9 30 9s30-4 30-9" />
      </g>
      <text
        x="46"
        y="146"
        textAnchor="middle"
        fontFamily="var(--font-mono)"
        fontSize="11"
        fill="color-mix(in srgb, var(--color-ice) 60%, transparent)"
      >
        BCM
      </text>
      <path
        className="lenz-dpa-flow"
        d="M84 88H124"
        stroke="var(--color-electric-400)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <g className="lenz-dpa-float">
        <line
          x1="165"
          y1="58"
          x2="165"
          y2="42"
          stroke="var(--color-electric-400)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle
          className="lenz-dpa-pulse"
          cx="165"
          cy="37"
          r="5"
          fill="var(--color-electric-400)"
        />
        <rect x="125" y="78" width="7" height="22" rx="3" fill="var(--color-navy-800)" />
        <rect x="198" y="78" width="7" height="22" rx="3" fill="var(--color-navy-800)" />
        <rect
          x="131"
          y="58"
          width="68"
          height="58"
          rx="16"
          fill="var(--color-navy-900)"
          stroke="var(--color-electric-400)"
          strokeWidth="2.5"
        />
        <rect x="141" y="70" width="48" height="30" rx="9" fill="var(--color-navy-975)" />
        <circle className="lenz-dpa-eye" cx="155" cy="85" r="5" fill="var(--syn-cyan)" />
        <circle className="lenz-dpa-eye" cx="175" cy="85" r="5" fill="var(--syn-cyan)" />
        <path
          d="M158 108h14"
          stroke="var(--color-electric-400)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>
      <path
        className="lenz-dpa-flow"
        d="M210 88H246"
        stroke="var(--color-electric-400)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <rect
        x="252"
        y="54"
        width="70"
        height="70"
        rx="10"
        fill="var(--color-navy-900)"
        stroke="var(--color-navy-800)"
        strokeWidth="1.5"
      />
      <rect x="260" y="64" width="16" height="9" rx="2" fill="var(--color-warn)" />
      <rect x="260" y="77" width="16" height="9" rx="2" fill="var(--color-warn)" />
      <rect x="260" y="90" width="16" height="9" rx="2" fill="var(--color-warn)" opacity="0.6" />
      <rect x="279" y="64" width="16" height="9" rx="2" fill="var(--color-electric-400)" />
      <rect
        x="279"
        y="77"
        width="16"
        height="9"
        rx="2"
        fill="var(--color-electric-400)"
        opacity="0.6"
      />
      <rect x="298" y="64" width="16" height="9" rx="2" fill="var(--color-ok)" />
      <text
        x="287"
        y="146"
        textAnchor="middle"
        fontFamily="var(--font-mono)"
        fontSize="11"
        fill="color-mix(in srgb, var(--color-ice) 60%, transparent)"
      >
        {board}
      </text>
    </svg>
  );
}
