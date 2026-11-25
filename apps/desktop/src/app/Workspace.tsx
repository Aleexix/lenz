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
import { SettingsDialog } from "@/settings/SettingsDialog";
import { useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore, type WorkspaceView } from "@/stores/workspace-store";
import { TerminalScreen } from "@/terminal/TerminalScreen";

type ViewItem = { id: WorkspaceView; action: ShortcutAction; icon: ReactNode };

const VIEWS: ViewItem[] = [
  { id: "terminal", action: "viewTerminal", icon: <TerminalIcon className="size-[19px]" /> },
  { id: "canvas", action: "viewCanvas", icon: <CanvasIcon className="size-[19px]" /> },
];

/** Ajustes va aparte, abajo a la izquierda de la barra lateral, y se abre como modal. */
const SETTINGS_VIEW: ViewItem = {
  id: "settings",
  action: "openSettings",
  icon: <SettingsIcon className="size-[19px]" />,
};

/** Pantalla de trabajo: barra lateral con las vistas (Terminal, Lienzo, Ajustes) y la vista elegida. */
export function Workspace() {
  const t = useT();
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);
  const themeId = useSettingsStore((s) => s.settings.theme);
  const settingsOpen = useSettingsDialog((s) => s.open);

  // Se recuerda la última vista (sin contar Ajustes) para "Vista al entrar: La última".
  useEffect(() => {
    if (view !== "settings") useSettingsStore.getState().update({ lastView: view });
  }, [view]);

  // Mod+1 / Mod+2 cambian de vista (y cierran Ajustes); Mod+, abre o cierra Ajustes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isShortcut(e, SETTINGS_VIEW.action)) {
        e.preventDefault();
        useSettingsDialog.getState().toggle();
        return;
      }
      const target = VIEWS.find((v) => isShortcut(e, v.action));
      if (!target) return;
      e.preventDefault();
      useSettingsDialog.getState().close();
      setView(target.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setView]);

  return (
    <div className="flex h-full flex-col bg-navy-975">
      {/* Barra superior: se arrastra la ventana desde aquí. En Windows deja sitio a los controles. */}
      <header
        data-tauri-drag-region
        className={`flex h-11 flex-none select-none items-center gap-3 bg-navy-975 ${isMac ? "pl-20" : "pl-4"} ${hasBackend() && !isMac ? "pr-36" : "pr-4"}`}
      >
        <span
          data-tauri-drag-region
          className="flex items-baseline gap-2 font-semibold text-[17px] tracking-[-0.035em]"
        >
          Lenz
          {/* Con el tema Belltech: "Lenz × Belltech". */}
          {themeId === "belltech" && (
            <>
              <span data-tauri-drag-region className="font-normal text-[13px] text-ice/60">
                ×
              </span>
              <BelltechLogo className="pointer-events-none h-5 w-auto self-baseline text-ice" />
            </>
          )}
        </span>
        <span data-tauri-drag-region className="font-mono text-[12px] text-ice/60">
          {t.workspace.header[view]}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Un solo rail: las vistas arriba, los proyectos debajo (un proyecto, sus dos vistas) y
        Ajustes al fondo. */}
        <nav
          aria-label={t.workspace.nav}
          className="flex w-[68px] flex-none flex-col items-center gap-1 bg-navy-975 py-2.5"
        >
          <BrandMark className="mb-1.5 w-7 text-ice opacity-90" />
          {VIEWS.map((v) => (
            <RailButton
              key={v.id}
              item={v}
              on={v.id === view && !settingsOpen}
              onSelect={setView}
            />
          ))}
          <span aria-hidden className="my-1.5 h-px w-6 flex-none bg-navy-800" />
          <div className="flex min-h-0 w-full flex-1 flex-col">
            <ProjectRail />
          </div>
          <RailButton
            item={SETTINGS_VIEW}
            on={settingsOpen}
            onSelect={() => useSettingsDialog.getState().toggle()}
          />
        </nav>

        {/* La vista va en una tarjeta con las esquinas redondeadas, apoyada sobre el fondo de la
        barra lateral y la superior. */}
        <main className="relative mr-1.5 mb-1.5 min-w-0 flex-1 overflow-hidden rounded-lg border border-navy-800 bg-navy-950">
          {view === "terminal" && <TerminalScreen />}
          {view === "canvas" && <Canvas />}
        </main>
        <SettingsDialog open={settingsOpen} onClose={() => useSettingsDialog.getState().close()} />
      </div>
    </div>
  );
}

type RailButtonProps = {
  item: ViewItem;
  on: boolean;
  onSelect: (view: WorkspaceView) => void;
};

/** Botón de una vista: solo el ícono; el nombre y el atajo quedan en el tooltip y para lectores de pantalla. */
function RailButton({ item, on, onSelect }: RailButtonProps) {
  const label = useT().workspace.views[item.id];
  const shortcut = useShortcutLabel(item.action);
  return (
    <button
      type="button"
      aria-current={on ? "page" : undefined}
      aria-label={label}
      title={`${label} (${shortcut})`}
      className={`group relative grid size-[38px] flex-none cursor-pointer place-items-center rounded-lg border-0 transition-[background-color,color,scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] motion-reduce:transition-none ${on ? "bg-navy-800 text-ice" : "bg-transparent text-ice/60 hover:text-ice"}`}
      onClick={() => onSelect(item.id)}
    >
      {/* Igual que en los proyectos: la marca del borde asoma corta al pasar el mouse y crece
      entera en la vista activa. Solo cambia de escala. */}
      <span
        aria-hidden
        className={`absolute top-2 -left-[15px] h-[22px] w-[3px] origin-left rounded-r bg-ice transition-[scale,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
          on
            ? "scale-100 opacity-100"
            : "scale-x-100 scale-y-0 opacity-0 group-hover:scale-y-[0.4] group-hover:opacity-60"
        }`}
      />
      {item.icon}
    </button>
  );
}
