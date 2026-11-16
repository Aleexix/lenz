import claudeSvg from "@/assets/providers/claude.svg?raw";
import geminiSvg from "@/assets/providers/googlegemini.svg?raw";

/** Nombre visible y color de marca de cada agente (ver `assets/providers/README.md`). */
export const PROVIDERS: Record<string, { name: string; color: string }> = {
  claude: { name: "Claude Code", color: "#D97757" },
  codex: { name: "Codex", color: "var(--color-ice)" },
  gemini: { name: "Gemini CLI", color: "#8E75B2" },
};

/** Saca el trazo de un SVG de Simple Icons (todos tienen un único `<path d="…">`). */
const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)?.[1] ?? "";

const PATHS: Record<string, string> = {
  claude: pathOf(claudeSvg),
  gemini: pathOf(geminiSvg),
};

type ProviderLogoProps = { provider: string; size?: number; className?: string };

/** Logo del agente en su color. Codex (sin logo libre) y los desconocidos llevan un ícono genérico. */
export function ProviderLogo({ provider, size = 13, className = "" }: ProviderLogoProps) {
  const path = PATHS[provider];
  const color = PROVIDERS[provider]?.color ?? "var(--color-ice)";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-none ${className}`}
      style={{ color }}
    >
      {path ? (
        <path fill="currentColor" d={path} />
      ) : (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="16" rx="3.5" />
          <path d="M7.5 9.5l3 2.5-3 2.5M12.5 15H16.5" />
        </g>
      )}
    </svg>
  );
}
