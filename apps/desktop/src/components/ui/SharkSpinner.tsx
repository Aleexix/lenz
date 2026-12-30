import { type CSSProperties, useMemo } from "react";

/**
 * Indicador de carga de Lenz: un anillo con un tiburón martillo (visto desde arriba) que nada en
 * la punta del arco. El cuerpo va en tres piezas que se doblan en cadena (cabeza, cuerpo, cola),
 * así nada ondulando; la estela del arco es el color del texto (`currentColor`).
 *
 * El anillo gira con CSS (`.lenz-shark-orbit`, que respeta `prefers-reduced-motion`); el nado,
 * con SMIL, que gira cada pieza sobre su articulación sin depender del `transform-origin` de CSS
 * dentro de un SVG. Con movimiento reducido no se agrega.
 */

const HEAD =
  "M84 -3 C86 -8 88 -13 91 -15.5 C93 -17 96 -16.5 97.5 -14.5 C99 -11 99.5 -5 99.5 0 C99.5 5 99 11 97.5 14.5 C96 16.5 93 17 91 15.5 C88 13 86 8 84 3 Z M88 -3.5 C80 -7.5 66 -8.5 52 -6.5 L47 -6 L47 6 L52 6.5 C66 8.5 80 7.5 88 3.5 Z M71 -7 C66 -12 59 -18 52 -21.5 C54.5 -16 57.5 -11 62 -7.2 Z M71 7 C66 12 59 18 52 21.5 C54.5 16 57.5 11 62 7.2 Z";
const BODY =
  "M54 -6.5 C46 -5.6 37 -4.2 25 -2.7 L25 2.7 C37 4.2 46 5.6 54 6.5 Z M38 -4.4 C35 -7 32 -8.6 28.5 -9.2 C30.5 -7 31.8 -5 32.8 -3.7 Z M38 4.4 C35 7 32 8.6 28.5 9.2 C30.5 7 31.8 5 32.8 3.7 Z";
const TAIL =
  "M29 -2.9 C23 -2.2 19 -1.7 14 -1.4 L14 1.4 C19 1.7 23 2.2 29 2.9 Z M16 -1.5 C10 -3.2 4.5 -5.8 0 -7.5 C2.2 -3 2.2 3 0 7.5 C4.5 5.8 10 3.2 16 1.5 Z";

/** Tramos de la estela (grados, opacidad): se apaga hacia atrás, sin degradado. */
const TRAIL: [number, number][] = [
  [42, 1],
  [34, 0.5],
  [28, 0.2],
];

const WAG = ".72s";

function Wag({
  from,
  to,
  cx,
  begin = 0,
}: {
  from: number;
  to: number;
  cx: number;
  begin?: number;
}) {
  return (
    <animateTransform
      attributeName="transform"
      type="rotate"
      values={`${from} ${cx} 0;${to} ${cx} 0;${from} ${cx} 0`}
      keyTimes="0;.5;1"
      calcMode="spline"
      keySplines=".45 0 .55 1;.45 0 .55 1"
      dur={WAG}
      begin={`${begin}s`}
      repeatCount="indefinite"
    />
  );
}

type SharkSpinnerProps = {
  /** Lado en px. */
  size?: number;
  /** Segundos por vuelta. */
  orbit?: number;
  className?: string;
  /** Texto para lectores de pantalla; sin él es decorativo. */
  label?: string;
};

export function SharkSpinner({ size = 20, orbit, className = "", label }: SharkSpinnerProps) {
  const reduced = useMemo(
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    [],
  );
  const big = size >= 40;
  const r = big ? 76 : 64;
  // Con poco espacio el trazo y el tiburón crecen, si no no se ven.
  const stroke = Math.max(3, (2.4 * 200) / size);
  const scale = size >= 80 ? 0.56 : big ? 0.62 : 0.8;
  const end = -90 - (30 * scale) / 0.62;
  const turn = orbit ?? (size >= 80 ? 2.6 : 1.8);
  let at = end;
  const arcs = TRAIL.map(([length, opacity]) => {
    const start = at - length;
    at = start;
    return { length, opacity, start };
  });
  const svg = { width: size, height: size, viewBox: "-100 -100 200 200" };
  const a11y = label
    ? { role: "img" as const, "aria-label": label }
    : { "aria-hidden": true as const };
  return (
    <span
      className={`relative inline-block flex-none ${className}`}
      style={{ width: size, height: size }}
      {...a11y}
    >
      <svg {...svg} className="absolute inset-0" aria-hidden="true">
        <circle r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={stroke} />
      </svg>
      <span
        className="lenz-shark-orbit absolute inset-0"
        style={{ "--orbit": `${turn}s` } as CSSProperties}
      >
        <svg {...svg} className="overflow-visible" aria-hidden="true">
          {arcs.map((a) => (
            <circle
              key={a.start}
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth={stroke}
              strokeLinecap="round"
              pathLength={360}
              strokeDasharray={`${a.length} 360`}
              opacity={a.opacity}
              transform={`rotate(${a.start})`}
            />
          ))}
          <g transform={`translate(0 ${-r}) scale(${scale}) translate(-52 0)`} className="fill-ice">
            <g transform="rotate(12 50 0)">
              {!reduced && <Wag from={9} to={16} cx={50} />}
              <path d={HEAD} />
              <circle cx="97.4" cy="-14" r="1.3" className="fill-navy-975" />
              <circle cx="97.4" cy="14" r="1.3" className="fill-navy-975" />
            </g>
            <g transform="rotate(-12 50 0)">
              {!reduced && <Wag from={-8} to={-17} cx={50} />}
              <path d={BODY} />
              <g transform="rotate(-14 27 0)">
                {!reduced && <Wag from={-32} to={4} cx={27} begin={-0.16} />}
                <path d={TAIL} />
              </g>
            </g>
          </g>
        </svg>
      </span>
    </span>
  );
}
