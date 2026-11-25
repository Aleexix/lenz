import { useEffect } from "react";
import { Canvas } from "@/canvas/Canvas";
import { BelltechLogo } from "@/components/ui/BelltechLogo";
import { BrandMark } from "@/components/ui/BrandMark";
import { CanvasIcon, SettingsIcon, TerminalIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { isMac } from "@/lib/platform";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { ProjectRail } from "@/projects/ProjectRail";
import { SettingsDialog } from "@/settings/SettingsDialog";
import { useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore, type WorkspaceView } from "@/stores/workspace-store";
import { TerminalScreen } from "@/terminal/TerminalScreen";
import { useWindowDrag } from "./use-window-drag";
import { type ViewItem, ViewSwitch } from "./ViewSwitch";

const VIEWS: ViewItem[] = [
  { id: "terminal", action: "viewTerminal", icon: <TerminalIcon className="size-[14px]" /> },
  { id: "canvas", action: "viewCanvas", icon: <CanvasIcon className="size-[14px]" /> },
];

/** Ajustes va aparte, abajo a la izquierda de la barra lateral, y se abre como modal. */
const SETTINGS_VIEW: ViewItem = {
  id: "settings",
  action: "openSettings",
  icon: <SettingsIcon className="size-[19px]" />,
};

/**
 * Pantalla de trabajo: barra superior con el interruptor de vista (Terminal | Lienzo), rail con
 * los proyectos y Ajustes, y la vista elegida.
 */
export function Workspace() {
  const t = useT();
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);
  const themeId = useSettingsStore((s) => s.settings.theme);
  const settingsOpen = useSettingsDialog((s) => s.open);
  const windowDrag = useWindowDrag();
  const projectName = useSettingsStore(
    (s) => s.settings.projects.find((p) => p.id === s.settings.activeProject)?.name ?? "",
  );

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
      {/* Barra superior: la ventana se arrastra desde sus zonas vacías y doble clic la maximiza
      (useWindowDrag); el interruptor sigue recibiendo clics. Tres columnas para que el interruptor
      de vista quede centrado de verdad: marca, interruptor y proyecto activo. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: es la barra de título (mover la ventana con el mouse), no un control. */}
      <header
        onPointerDown={windowDrag.onPointerDown}
        onDoubleClick={windowDrag.onDoubleClick}
        className={`grid h-11 flex-none select-none grid-cols-[1fr_auto_1fr] items-center gap-4 bg-navy-975 ${isMac ? "pl-20" : "pl-4"} pr-4`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <BrandMark className="pointer-events-none w-5 flex-none text-ice opacity-90" />
          <span className="-ml-1 flex items-baseline gap-2 font-semibold text-[15.5px] tracking-[-0.035em]">
            Lenz
            {/* Con el tema Belltech: "Lenz × Belltech". */}
            {themeId === "belltech" && (
              <>
                <span className="font-normal text-[13px] text-ice/60">×</span>
                <BelltechLogo className="pointer-events-none h-5 w-auto self-baseline text-ice" />
              </>
            )}
          </span>
        </div>
        <ViewSwitch
          views={VIEWS}
          view={view}
          onSelect={(v) => {
            useSettingsDialog.getState().close();
            setView(v);
          }}
        />
        <span className="min-w-0 justify-self-end truncate font-mono text-[12px] text-ice/60">
          {projectName}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* El rail: los proyectos arriba y Ajustes al fondo (las vistas están en la barra superior). */}
        <nav
          aria-label={t.workspace.sidebar}
          className="flex w-[68px] flex-none flex-col items-center gap-1 bg-navy-975 py-2.5"
        >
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
