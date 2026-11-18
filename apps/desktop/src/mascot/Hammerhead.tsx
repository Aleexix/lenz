import { useId } from "react";
import type { Mood } from "./mascot-mood";

/**
 * La mascota de Lenz: un tiburón martillo de frente, con los ojos en las puntas del martillo.
 * Cada estado de ánimo cambia los ojos, la boca y la animación (clases `lenz-m-*` de styles.css).
 */
export function Hammerhead({ mood, size = 64 }: { mood: Mood; size?: number }) {
  // Id propio: un degradado de un SVG oculto (display: none) no se pinta en los demás.
  const gradient = `lenz-m-body-${useId().replace(/:/g, "")}`;
  return (
    <svg
      width={size}
      height={size * (100 / 120)}
      viewBox="0 0 120 100"
      aria-hidden="true"
      className={`lenz-m lenz-m-${mood} overflow-visible`}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7db2ff" />
          <stop offset="1" stopColor="#2f6bf0" />
        </linearGradient>
      </defs>

      {/* Burbujas (trabajando) y Zzz (durmiendo). */}
      <g className="lenz-m-bubbles" fill="none" stroke="#9cc4ff" strokeWidth="1.6">
        <circle cx="96" cy="58" r="3" />
        <circle cx="104" cy="66" r="2.2" />
        <circle cx="100" cy="74" r="1.6" />
      </g>
      <g
        className="lenz-m-zzz"
        fill="#9cc4ff"
        fontFamily="ui-monospace, monospace"
        fontWeight="700"
      >
        <text x="98" y="20" fontSize="12">
          z
        </text>
        <text x="106" y="10" fontSize="9">
          z
        </text>
      </g>

      <g className="lenz-m-body">
        {/* Cola */}
        <path d="M60 84 L50 98 Q60 92 70 98 Z" fill="#2f6bf0" />
        {/* Aletas laterales */}
        <path className="lenz-m-fin-l" d="M42 62 Q26 70 24 80 Q36 74 46 72 Z" fill="#3d7af2" />
        <path className="lenz-m-fin-r" d="M78 62 Q94 70 96 80 Q84 74 74 72 Z" fill="#3d7af2" />
        {/* Aleta dorsal */}
        <path d="M60 6 Q66 16 70 26 L50 26 Q54 16 60 6 Z" fill="#2f6bf0" />
        {/* Cuerpo y panza */}
        <path d="M40 36 Q40 88 60 90 Q80 88 80 36 Z" fill={`url(#${gradient})`} />
        <path d="M48 56 Q50 84 60 86 Q70 84 72 56 Q60 62 48 56 Z" fill="#eef3fd" opacity="0.92" />
        {/* El martillo */}
        <rect x="6" y="22" width="108" height="26" rx="13" fill={`url(#${gradient})`} />
        <rect x="14" y="25" width="92" height="6" rx="3" fill="#ffffff" opacity="0.18" />

        {/* Cachetes (felices) */}
        <g className="lenz-m-blush" fill="#ff8fb3" opacity="0.7">
          <ellipse cx="30" cy="44" rx="5" ry="2.6" />
          <ellipse cx="90" cy="44" rx="5" ry="2.6" />
        </g>

        <Eyes mood={mood} />
        <Mouth mood={mood} />
      </g>

      {/* Signo de alerta (esperando). */}
      <g className="lenz-m-alert">
        <circle cx="60" cy="-4" r="9" fill="#ffb02e" />
        <path d="M60 -9 V-3" stroke="#050b22" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="60" cy="1.2" r="1.5" fill="#050b22" />
      </g>

      {/* Destellos (celebrando). */}
      <g className="lenz-m-sparkles" fill="#ffd66b">
        <path d="M14 8 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z" />
        <path d="M104 4 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 Z" />
        <path d="M110 52 l1.3 3 3 1.3 -3 1.3 -1.3 3 -1.3 -3 -3 -1.3 3 -1.3 Z" />
      </g>
    </svg>
  );
}

const EYE_X = [18, 102];

function Eyes({ mood }: { mood: Mood }) {
  if (mood === "sleep") {
    return (
      <g stroke="#050b22" strokeWidth="2.4" strokeLinecap="round" fill="none">
        {EYE_X.map((x) => (
          <path key={x} d={`M${x - 5} 36 Q${x} 40 ${x + 5} 36`} />
        ))}
      </g>
    );
  }
  if (mood === "celebrate") {
    return (
      <g stroke="#050b22" strokeWidth="2.6" strokeLinecap="round" fill="none">
        {EYE_X.map((x) => (
          <path key={x} d={`M${x - 5} 38 Q${x} 31 ${x + 5} 38`} />
        ))}
      </g>
    );
  }
  const wide = mood === "waiting";
  const r = wide ? 7 : 6;
  // Trabajando mira hacia la terminal (abajo); esperando, de frente y con los ojos grandes.
  const look = mood === "working" ? { dx: 0, dy: 1.6 } : { dx: 0, dy: 0 };
  return (
    <g className="lenz-m-eyes">
      {EYE_X.map((x) => (
        <g key={x}>
          <circle cx={x} cy={35} r={r} fill="#ffffff" />
          <circle cx={x + look.dx} cy={35 + look.dy} r={wide ? 3.6 : 3.2} fill="#050b22" />
          <circle cx={x + 1.4} cy={33.4 + look.dy} r="1.1" fill="#ffffff" />
        </g>
      ))}
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  switch (mood) {
    case "celebrate":
      return (
        <path
          d="M50 52 Q60 66 70 52 Z"
          fill="#050b22"
          stroke="#050b22"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      );
    case "waiting":
      return <ellipse cx="60" cy="56" rx="4" ry="5" fill="#050b22" />;
    case "working":
      return (
        <path
          d="M54 55 Q60 58 66 55"
          stroke="#050b22"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
      );
    case "sleep":
      return <ellipse cx="60" cy="56" rx="2.4" ry="1.8" fill="#050b22" opacity="0.8" />;
    default:
      return (
        <path
          d="M52 53 Q60 61 68 53"
          stroke="#050b22"
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
        />
      );
  }
}
