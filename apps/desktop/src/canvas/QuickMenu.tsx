import { useEffect, useRef } from "react";
import { launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { KIND_ACTION } from "@/lib/shortcuts";
import { isShortcut, useShortcutLabels } from "@/lib/use-shortcuts";
import { useCanvasStore } from "@/stores/canvas-store";
import { KindBadge } from "./nodes/NodeWindow";
import { ProviderLogo } from "./ProviderLogo";
import type { ContentKind } from "./types";

/** Las notas ya no se crean (las de lienzos viejos se siguen viendo y se pueden borrar). */
const OPTIONS: ContentKind[] = ["terminal", "task", "timer", "metrics"];

/** Menú rápido para elegir qué nodo crear (doble clic, "+", o conexión soltada en el vacío). */
export function QuickMenu() {
  const t = useT();
  const menu = useCanvasStore((s) => s.menu);
  const closeMenu = useCanvasStore((s) => s.closeMenu);
  const createAt = useCanvasStore((s) => s.createAt);
  const ref = useRef<HTMLDivElement>(null);
  const agents = useInstalledAgents(menu !== null);
  const label = useShortcutLabels();

  useEffect(() => {
    if (!menu) return;
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu();
        return;
      }
      // Los agentes van con números: 1 = el predeterminado.
      const agent = /^[1-9]$/.test(e.key) ? agents[Number(e.key) - 1] : undefined;
      const option = OPTIONS.find((kind) => {
        const action = KIND_ACTION[kind];
        return action !== undefined && isShortcut(e, action);
      });
      if (!option && !agent) return;
      // El atajo lo resuelve el menú, no el lienzo.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (agent) void createAt("terminal", menu.place, launchSpec(agent));
      else if (option) void createAt(option, menu.place);
    };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [menu, closeMenu, createAt, agents]);

  if (!menu) return null;
  // Que no se salga de la ventana.
  const left = Math.min(menu.clientX + 8, window.innerWidth - 240);
  const top = Math.max(
    8,
    Math.min(menu.clientY + 8, window.innerHeight - 290 - agents.length * 46),
  );

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-[15] flex min-w-[220px] flex-col gap-px rounded-[14px] border border-electric-400/40 bg-navy-900 p-[5px] shadow-pop"
      style={{ left, top }}
    >
      <h5 className="mx-2 mt-[3px] mb-[5px] font-medium text-micro text-ice/60 uppercase tracking-[0.08em]">
        {t.canvas.quickMenu.titles[menu.place.kind]}
      </h5>
      {OPTIONS.map((kind) => {
        const disabled = kind === "terminal" && !hasBackend();
        return (
          <button
            key={kind}
            type="button"
            role="menuitem"
            disabled={disabled}
            className="flex cursor-pointer items-center gap-[9px] rounded-lg border-0 bg-transparent px-2 py-[7px] text-left text-body hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none disabled:cursor-default disabled:opacity-40"
            onClick={() => void createAt(kind, menu.place)}
          >
            <KindBadge kind={kind} />
            <span>
              {t.canvas.kinds[kind]}
              <em className="block text-caption text-ice/60 not-italic">
                {disabled ? t.canvas.quickMenu.desktopOnly : t.canvas.quickMenu.hints[kind]}
              </em>
            </span>
            {KIND_ACTION[kind] && (
              <small className="ml-auto font-mono text-caption text-ice/60">
                {label(KIND_ACTION[kind])}
              </small>
            )}
          </button>
        );
      })}
      {hasBackend() && (
        <>
          <h5 className="mx-2 mt-[7px] mb-[5px] font-medium text-micro text-ice/60 uppercase tracking-[0.08em]">
            {t.canvas.quickMenu.agents}
          </h5>
          {agents.length === 0 && (
            <p className="m-0 mx-2 mb-1.5 text-caption text-ice/60">
              {t.canvas.quickMenu.noAgents}
            </p>
          )}
          {agents.map((agent, i) => (
            <button
              key={agent.id}
              type="button"
              role="menuitem"
              className="flex cursor-pointer items-center gap-[9px] rounded-lg border-0 bg-transparent px-2 py-[7px] text-left text-body hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none"
              onClick={() => void createAt("terminal", menu.place, launchSpec(agent))}
            >
              <span className="grid size-[22px] flex-none place-items-center rounded-md bg-navy-800">
                <ProviderLogo provider={agent.provider} size={13} />
              </span>
              <span className="min-w-0">
                <span className="block truncate">{agent.name}</span>
                <em className="block truncate text-caption text-ice/60 not-italic">
                  {t.canvas.quickMenu.agentHint(agent.command)}
                </em>
              </span>
              {i < 9 && (
                <small className="ml-auto font-mono text-caption text-ice/60">{i + 1}</small>
              )}
            </button>
          ))}
        </>
      )}
    </div>
  );
}
