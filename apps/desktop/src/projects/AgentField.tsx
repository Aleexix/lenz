import { type CSSProperties, useEffect, useRef } from "react";
import cline from "@/assets/agents/cline.svg?url";
import codex from "@/assets/agents/codex.svg?url";
import cursor from "@/assets/agents/cursor.svg?url";
import deepseek from "@/assets/agents/deepseek.svg?url";
import copilot from "@/assets/agents/github-copilot.svg?url";
import gemini from "@/assets/agents/google-gemini.svg?url";
import jules from "@/assets/agents/google-jules.svg?url";
import goose from "@/assets/agents/goose-codename.svg?url";
import grok from "@/assets/agents/grok.svg?url";
import junie from "@/assets/agents/junie.svg?url";
import kimi from "@/assets/agents/kimi.svg?url";
import mistral from "@/assets/agents/mistral.svg?url";
import hermes from "@/assets/agents/nousresearch-hermes.svg?url";
import ollama from "@/assets/agents/ollama.svg?url";
import openclaw from "@/assets/agents/openclaw-moltbot-clawdbot.svg?url";
import opencode from "@/assets/agents/opencode.svg?url";
import openhands from "@/assets/agents/openhands.svg?url";
import perplexity from "@/assets/agents/perplexity.svg?url";
import qwen from "@/assets/agents/qwen.svg?url";
import roo from "@/assets/agents/roocode.svg?url";
import warp from "@/assets/agents/warp.svg?url";
import claude from "@/assets/providers/claude-code.svg?url";
import { agentSpots } from "./agent-field-layout";

type Agent = { name: string; url: string; color: string };

const ICE = "var(--color-ice)";

/**
 * Agentes de CLI de la bienvenida (ver `assets/agents/README.md`), en el orden en que ocupan las
 * celdas, mezclados para que no queden colores parecidos juntos. `color`: el de su marca cuando la
 * linterna los alcanza. Las marcas negras o blancas brillan con el color del texto; Hermes y Jules
 * van un poco más claros que su color para que se vean sobre fondo oscuro.
 */
const AGENTS: Agent[] = [
  { name: "Codex", url: codex, color: ICE },
  { name: "Gemini", url: gemini, color: "#8e75b2" },
  { name: "OpenClaw", url: openclaw, color: "#ff4d4d" },
  { name: "Cursor", url: cursor, color: ICE },
  { name: "Warp", url: warp, color: "#01a4ff" },
  { name: "Grok", url: grok, color: ICE },
  { name: "Mistral", url: mistral, color: "#fa520f" },
  { name: "Claude Code", url: claude, color: "#d97757" },
  { name: "DeepSeek", url: deepseek, color: "#4d6bfe" },
  { name: "opencode", url: opencode, color: ICE },
  { name: "Junie", url: junie, color: "#47e054" },
  { name: "Hermes", url: hermes, color: "#4fb0c6" },
  { name: "Kimi", url: kimi, color: ICE },
  { name: "Perplexity", url: perplexity, color: "#1fb8cd" },
  { name: "GitHub Copilot", url: copilot, color: "#8957e5" },
  { name: "Cline", url: cline, color: ICE },
  { name: "Qwen", url: qwen, color: "#7d73f5" },
  { name: "Roo Code", url: roo, color: ICE },
  { name: "Jules", url: jules, color: "#8c79e6" },
  { name: "Goose", url: goose, color: ICE },
  { name: "Ollama", url: ollama, color: ICE },
  { name: "OpenHands", url: openhands, color: ICE },
];

const SPOTS = agentSpots(AGENTS.length);

/** Hasta dónde alumbra la linterna, en px. */
const REACH = 240;

/**
 * Un logo monocromo: la forma del SVG como máscara. La URL va entre comillas: Vite incrusta los SVG
 * chicos como `data:` (con espacios y comillas simples), y sin comillas `url(...)` no es válido y
 * la máscara no se aplica (se ve un cuadrado).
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

/**
 * Los agentes repartidos por toda la pantalla, tenues, detrás del texto. El mouse es una linterna:
 * los que están cerca se encienden con el color de su marca y brillan más cuanto más cerca están,
 * y un halo suave lo sigue. Al pasar justo encima, cada uno muestra su nombre.
 *
 * La linterna no re-renderiza React: en cada cuadro solo cambia `--lit` (0 a 1) de cada logo.
 * Escucha el mouse en el contenedor (`parentElement`), así también alumbra al pasar sobre el texto.
 * Es decoración: los lectores de pantalla leen el texto de la bienvenida.
 */
export function AgentField() {
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const root = rootRef.current;
    const area = root?.parentElement;
    if (!root || !area) return;
    let centers: { x: number; y: number }[] = [];
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;

    const measure = () => {
      centers = itemRefs.current.map((el) => {
        const box = el?.getBoundingClientRect();
        return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: 0, y: 0 };
      });
    };
    const paint = () => {
      frame = 0;
      itemRefs.current.forEach((el, i) => {
        const c = centers[i];
        if (!el || !c) return;
        let lit = 0;
        if (pointer) {
          const t = Math.max(0, 1 - Math.hypot(c.x - pointer.x, c.y - pointer.y) / REACH);
          lit = t * t * (3 - 2 * t);
        }
        el.style.setProperty("--lit", lit.toFixed(3));
      });
      if (pointer) {
        const box = root.getBoundingClientRect();
        root.style.setProperty("--mx", `${pointer.x - box.left}px`);
        root.style.setProperty("--my", `${pointer.y - box.top}px`);
      }
      root.style.setProperty("--spot", pointer ? "1" : "0");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      schedule();
    };
    const onLeave = () => {
      pointer = null;
      schedule();
    };
    const onLayout = () => {
      measure();
      schedule();
    };

    measure();
    const observer = new ResizeObserver(onLayout);
    observer.observe(root);
    area.addEventListener("pointermove", onMove);
    area.addEventListener("pointerleave", onLeave);
    area.addEventListener("scroll", onLayout, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerleave", onLeave);
      area.removeEventListener("scroll", onLayout);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      aria-hidden
      className="absolute inset-0 [--grow:0.14] motion-reduce:[--grow:0]"
    >
      {/* El halo de la linterna. */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-300 motion-reduce:transition-none"
        style={{
          opacity: "var(--spot, 0)",
          background:
            "radial-gradient(280px circle at var(--mx, 50%) var(--my, 50%), color-mix(in srgb, var(--color-ice) 7%, transparent), transparent 70%)",
        }}
      />
      {AGENTS.map((agent, i) => {
        const spot = SPOTS[i];
        if (!spot) return null;
        const mask = maskOf(agent.url);
        return (
          <div
            key={agent.name}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            className="group/agent absolute -translate-x-1/2 -translate-y-1/2 cursor-default p-3"
            style={
              { left: `${spot.x}%`, top: `${spot.y}%`, "--agent": agent.color } as CSSProperties
            }
          >
            <div
              className="relative transition-[scale,filter] duration-150 ease-out motion-reduce:transition-none"
              style={{
                width: spot.size,
                height: spot.size,
                scale: "calc(1 + var(--lit, 0) * var(--grow))",
                filter: "drop-shadow(0 0 calc(var(--lit, 0) * 22px) var(--agent))",
              }}
            >
              <span className="absolute inset-0 bg-ice/20" style={mask} />
              <span
                className="absolute inset-0 transition-opacity duration-150 ease-out motion-reduce:transition-none"
                style={{ ...mask, background: "var(--agent)", opacity: "var(--lit, 0)" }}
              />
            </div>
            <span className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 -translate-y-1 whitespace-nowrap font-medium text-caption text-ice/85 opacity-0 transition-[opacity,translate] duration-200 ease-out group-hover/agent:translate-y-0 group-hover/agent:opacity-100 motion-reduce:transition-none">
              {agent.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
