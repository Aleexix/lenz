import { type CSSProperties, useEffect, useState } from "react";
import antigravity from "@/assets/agents/antigravity.svg?url";
import codex from "@/assets/agents/codex.svg?url";
import deepseek from "@/assets/agents/deepseek.svg?url";
import copilot from "@/assets/agents/github-copilot.svg?url";
import grok from "@/assets/agents/grok.svg?url";
import mistral from "@/assets/agents/mistral.svg?url";
import hermes from "@/assets/agents/nousresearch-hermes.svg?url";
import nvidia from "@/assets/agents/nvidia.svg?url";
import opencode from "@/assets/agents/opencode.svg?url";
import qwen from "@/assets/agents/qwen.svg?url";
import claude from "@/assets/providers/claude-code.svg?url";
import { BrandMark } from "@/components/ui/BrandMark";

type Agent = { name: string; url: string; color: string };

const ICE = "var(--color-ice)";

/**
 * Agentes de CLI que se turnan al lado del logo de Lenz (ver `assets/agents/README.md`). `color`:
 * el de su marca; las marcas negras o blancas usan el color del texto.
 */
const AGENTS: Agent[] = [
  { name: "Claude Code", url: claude, color: "#d97757" },
  { name: "Codex", url: codex, color: ICE },
  { name: "Antigravity", url: antigravity, color: "#3186ff" },
  { name: "DeepSeek", url: deepseek, color: "#4d6bfe" },
  { name: "Hermes", url: hermes, color: "#4fb0c6" },
  { name: "Grok", url: grok, color: ICE },
  { name: "Mistral", url: mistral, color: "#fa520f" },
  { name: "Qwen Code", url: qwen, color: "#7d73f5" },
  { name: "NVIDIA", url: nvidia, color: "#76b900" },
  { name: "GitHub Copilot", url: copilot, color: "#8957e5" },
  { name: "opencode", url: opencode, color: ICE },
];

/** Cada cuánto entra el siguiente agente, en ms. */
const STEP_MS = 1800;

/**
 * La URL va entre comillas: Vite incrusta los SVG chicos como `data:` (con espacios y comillas
 * simples), y sin comillas `url(...)` no es válido y la máscara no se aplica.
 */
const maskOf = (url: string): CSSProperties => ({
  maskImage: `url("${url}")`,
  WebkitMaskImage: `url("${url}")`,
  maskSize: "contain",
  WebkitMaskSize: "contain",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskPosition: "center",
  WebkitMaskPosition: "center",
});

/** Dónde está cada agente respecto del que se ve: el actual, el que acaba de salir o el que espera. */
function slot(index: number, current: number): string {
  if (index === current) return "translate-y-0 scale-100 opacity-100";
  const previous = (current - 1 + AGENTS.length) % AGENTS.length;
  return index === previous
    ? "-translate-y-2.5 scale-[0.85] opacity-0 motion-reduce:translate-y-0 motion-reduce:scale-100"
    : "translate-y-2.5 scale-[0.85] opacity-0 motion-reduce:translate-y-0 motion-reduce:scale-100";
}

const MOTION =
  "transition-[opacity,translate,scale] duration-[450ms] ease-[cubic-bezier(0.2,0.7,0.3,1)]";

/**
 * Logo de Lenz × el agente de turno: los agentes se van turnando (entran desde abajo y salen hacia
 * arriba) con su nombre debajo, para decir que en Lenz se usa el modelo que quieras. Con
 * `prefers-reduced-motion` solo cambian con un fundido. Es decoración: el texto de la bienvenida
 * nombra a los agentes para los lectores de pantalla.
 */
export function ModelCarousel() {
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrent((i) => (i + 1) % AGENTS.length), STEP_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div aria-hidden className="flex flex-col items-center">
      <div className="flex items-center gap-5">
        <BrandMark className="w-[52px] text-ice" />
        <span className="font-mono text-ice/35 text-ui">×</span>
        <div className="relative size-[38px]">
          {AGENTS.map((agent, i) => (
            <span
              key={agent.name}
              className={`absolute inset-0 ${MOTION} ${slot(i, current)}`}
              style={{ ...maskOf(agent.url), background: agent.color }}
            />
          ))}
        </div>
      </div>
      <div className="relative mt-3.5 h-[18px] w-56 overflow-hidden font-mono text-ice/60 text-small">
        {AGENTS.map((agent, i) => (
          <span key={agent.name} className={`absolute inset-x-0 ${MOTION} ${slot(i, current)}`}>
            {agent.name}
          </span>
        ))}
      </div>
    </div>
  );
}
