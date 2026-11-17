import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { type AgentProfile, launchSpec } from "@/agents/profiles";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { KIND_ACTION } from "@/lib/shortcuts";
import { isShortcut, useShortcutLabels } from "@/lib/use-shortcuts";
import { useCanvasStore } from "@/stores/canvas-store";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";
import { KindBadge } from "./nodes/NodeWindow";
import { ProviderLogo } from "./ProviderLogo";
import type { ContentKind } from "./types";

const OPTIONS: ContentKind[] = ["terminal", "task", "note"];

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
      const option = OPTIONS.find((kind) => isShortcut(e, KIND_ACTION[kind]));
      if (!option && !agent) return;
      // El atajo lo resuelve el menú, no el lienzo.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (agent) createAt("terminal", menu.place, launchSpec(agent));
      else if (option) createAt(option, menu.place);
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
  const top = Math.min(menu.clientY + 8, window.innerHeight - 190 - agents.length * 46);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-[15] flex min-w-[220px] flex-col gap-px rounded-[11px] border border-electric-400/40 bg-navy-900 p-[5px] shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
      style={{ left, top }}
    >
      <h5 className="mx-2 mt-[3px] mb-[5px] font-medium font-mono text-[10px] text-ice/40 uppercase tracking-[0.08em]">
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
            className="flex cursor-pointer items-center gap-[9px] rounded-[7px] border-0 bg-transparent px-2 py-[7px] text-left text-[13px] hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none disabled:cursor-default disabled:opacity-40"
            onClick={() => createAt(kind, menu.place)}
          >
            <KindBadge kind={kind} />
            <span>
              {t.canvas.kinds[kind]}
              <em className="block text-[11px] text-ice/50 not-italic">
                {disabled ? t.canvas.quickMenu.desktopOnly : t.canvas.quickMenu.hints[kind]}
              </em>
            </span>
            <small className="ml-auto font-mono text-[10.5px] text-ice/40">
              {label(KIND_ACTION[kind])}
            </small>
          </button>
        );
      })}
      {hasBackend() && (
        <>
          <h5 className="mx-2 mt-[7px] mb-[5px] font-medium font-mono text-[10px] text-ice/40 uppercase tracking-[0.08em]">
            {t.canvas.quickMenu.agents}
          </h5>
          {agents.length === 0 && (
            <p className="m-0 mx-2 mb-1.5 text-[11px] text-ice/45">{t.canvas.quickMenu.noAgents}</p>
          )}
          {agents.map((agent, i) => (
            <button
              key={agent.id}
              type="button"
              role="menuitem"
              className="flex cursor-pointer items-center gap-[9px] rounded-[7px] border-0 bg-transparent px-2 py-[7px] text-left text-[13px] hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none"
              onClick={() => createAt("terminal", menu.place, launchSpec(agent))}
            >
              <span className="grid size-[22px] flex-none place-items-center rounded-md bg-navy-800">
                <ProviderLogo provider={agent.provider} size={13} />
              </span>
              <span className="min-w-0">
                <span className="block truncate">{agent.name}</span>
                <em className="block truncate text-[11px] text-ice/50 not-italic">
                  {t.canvas.quickMenu.agentHint(agent.command)}
                </em>
              </span>
              {i < 9 && (
                <small className="ml-auto font-mono text-[10.5px] text-ice/40">{i + 1}</small>
              )}
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** Perfiles de Proveedores cuyo comando está instalado, con el predeterminado primero. */
function useInstalledAgents(open: boolean): AgentProfile[] {
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const defaultId = useSettingsStore((s) => s.settings.defaultProfile);
  const check = useCommandsStore((s) => s.check);
  const paths = useCommandsStore(useShallow((s) => profiles.map((x) => s.paths[x.command.trim()])));

  useEffect(() => {
    if (open) void check(profiles.map((x) => x.command));
  }, [open, profiles, check]);

  const installed = profiles.filter((_, i) => paths[i]);
  return [
    ...installed.filter((x) => x.id === defaultId),
    ...installed.filter((x) => x.id !== defaultId),
  ];
}
