import antigravitySvg from "@/assets/providers/antigravity.svg?raw";
import claudeCodeSvg from "@/assets/providers/claude-code.svg?raw";
import openaiSvg from "@/assets/providers/openai.svg?raw";

/** Nombre visible y color de marca de cada agente (ver `assets/providers/README.md`). */
export const PROVIDERS: Record<string, { name: string; color: string }> = {
  claude: { name: "Claude Code", color: "#D97757" },
  codex: { name: "Codex", color: "var(--color-ice)" },
  antigravity: { name: "Antigravity", color: "#3186FF" },
};

/** Saca el trazo de un SVG con un único `<path d="…">` (ver `assets/providers/README.md`). */
const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)?.[1] ?? "";

const PATHS: Record<string, string> = {
  claude: pathOf(claudeCodeSvg),
  antigravity: pathOf(antigravitySvg),
  codex: pathOf(openaiSvg),
};

/** Logos cuyo trazo tiene huecos. */
const EVEN_ODD = new Set(["codex", "claude", "antigravity"]);

type ProviderLogoProps = { provider: string; size?: number; className?: string };

/** Logo del agente en su color. Los agentes desconocidos llevan un ícono genérico. */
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
        // Los trazos de OpenAI y de Claude Code (los ojos) tienen huecos: necesitan `evenodd`.
        <path
          fill="currentColor"
          fillRule={EVEN_ODD.has(provider) ? "evenodd" : undefined}
          d={path}
        />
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
