import type { ReactNode } from "react";
import { useEffect } from "react";
import { Canvas } from "@/canvas/Canvas";
import { BelltechLogo } from "@/components/ui/BelltechLogo";
import { BrandMark } from "@/components/ui/BrandMark";
import { CanvasIcon, SettingsIcon, TerminalIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import type { ShortcutAction } from "@/lib/shortcuts";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { ProjectRail } from "@/projects/ProjectRail";
import { SettingsScreen } from "@/settings/SettingsScreen";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore, type WorkspaceView } from "@/stores/workspace-store";
import { TerminalScreen } from "@/terminal/TerminalScreen";

type ViewItem = { id: WorkspaceView; action: ShortcutAction; icon: ReactNode };

const VIEWS: ViewItem[] = [
  { id: "terminal", action: "viewTerminal", icon: <TerminalIcon className="size-5" /> },
  { id: "canvas", action: "viewCanvas", icon: <CanvasIcon className="size-5" /> },
];

/** Ajustes va aparte, abajo a la izquierda de la barra lateral. */
const SETTINGS_VIEW: ViewItem = {
  id: "settings",
  action: "openSettings",
  icon: <SettingsIcon className="size-5" />,
};

/** Pantalla de trabajo: barra lateral con las vistas (Terminal, Lienzo, Ajustes) y la vista elegida. */
export function Workspace() {
  const t = useT();
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);
  const themeId = useSettingsStore((s) => s.settings.theme);

  // Se recuerda la última vista (sin contar Ajustes) para "Vista al entrar: La última".
  useEffect(() => {
    if (view !== "settings") useSettingsStore.getState().update({ lastView: view });
  }, [view]);

  // Mod+1 / Mod+2 cambian de vista; Mod+, abre Ajustes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = [...VIEWS, SETTINGS_VIEW].find((v) => isShortcut(e, v.action));
      if (!target) return;
      e.preventDefault();
      setView(target.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setView]);

  return (
    <div className="flex h-full flex-col bg-navy-950">
      {/* Barra superior: se arrastra la ventana desde aquí. En Windows deja sitio a los controles. */}
      <header
        data-tauri-drag-region
        className={`flex h-11 flex-none select-none items-center gap-3 border-electric-400/15 border-b bg-navy-975 ${isMac ? "pl-20" : "pl-4"} ${hasBackend() && !isMac ? "pr-36" : "pr-4"}`}
      >
        <span
          data-tauri-drag-region
          className="flex items-baseline gap-2 font-semibold text-[17px] tracking-[-0.035em]"
        >
          Lenz
          {/* Con el tema Belltech: "Lenz × Belltech". */}
          {themeId === "belltech" && (
            <>
              <span data-tauri-drag-region className="font-normal text-[13px] text-ice/45">
                ×
              </span>
              <BelltechLogo className="pointer-events-none h-5 w-auto self-baseline text-ice" />
            </>
          )}
        </span>
        <span data-tauri-drag-region className="font-mono text-[12px] text-ice/45">
          {t.workspace.header[view]}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label={t.workspace.nav}
          className="flex w-[68px] flex-none flex-col items-center gap-1.5 border-electric-400/15 border-r bg-navy-975 py-3"
        >
          <BrandMark className="mb-2 w-8 text-ice opacity-90" />
          {VIEWS.map((v) => (
            <RailButton key={v.id} item={v} on={v.id === view} onSelect={setView} />
          ))}
          <div className="flex-1" />
          <RailButton item={SETTINGS_VIEW} on={view === "settings"} onSelect={setView} iconOnly />
        </nav>

        {/* El rail de proyectos es el mismo en Terminal y en Lienzo: un proyecto, sus dos vistas. */}
        {view !== "settings" && <ProjectRail />}
        <main className="relative min-w-0 flex-1">
          {view === "terminal" && <TerminalScreen />}
          {view === "canvas" && <Canvas />}
          {view === "settings" && <SettingsScreen />}
        </main>
      </div>
    </div>
  );
}

type RailButtonProps = {
  item: ViewItem;
  on: boolean;
  onSelect: (view: WorkspaceView) => void;
  /** Solo el ícono (Ajustes); el nombre queda en el tooltip y para lectores de pantalla. */
  iconOnly?: boolean;
};

function RailButton({ item, on, onSelect, iconOnly = false }: RailButtonProps) {
  const label = useT().workspace.views[item.id];
  const shortcut = useShortcutLabel(item.action);
  return (
    <button
      type="button"
      aria-current={on ? "page" : undefined}
      aria-label={iconOnly ? label : undefined}
      title={`${label} (${shortcut})`}
      className={`flex w-14 cursor-pointer flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[10.5px] transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "border-electric-400/60 bg-electric-600 text-white shadow-[0_0_0_3px_rgba(47,107,240,0.25)]" : "border-transparent bg-transparent text-ice/55 hover:bg-navy-900 hover:text-ice"}`}
      onClick={() => onSelect(item.id)}
    >
      {item.icon}
      {!iconOnly && label}
    </button>
  );
}
