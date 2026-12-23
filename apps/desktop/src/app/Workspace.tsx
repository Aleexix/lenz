import { lazy, Suspense, useEffect, useState } from "react";
import { BoardScreen } from "@/board/BoardScreen";
import { ChatScreen } from "@/chat/ChatScreen";
import { BelltechLogo } from "@/components/ui/BelltechLogo";
import { BrandMark } from "@/components/ui/BrandMark";
import { BoardIcon, CanvasIcon, ChatIcon, NotesIcon, SettingsIcon } from "@/components/ui/icons";
import { preloadFileEditor } from "@/explorer/FileEditor";
import { useT } from "@/i18n/i18n";
import { whenIdle } from "@/lib/idle";
import { hasBackend } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { NotesScreen, preloadNoteEditor } from "@/notes/NotesScreen";
import { NoProjects } from "@/projects/NoProjects";
import { ProjectRail } from "@/projects/ProjectRail";
import { preloadSettings, SettingsDialog } from "@/settings/SettingsDialog";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore, type WorkspaceView } from "@/stores/workspace-store";
import { CanvasScreen } from "./CanvasScreen";
import { useWindowDrag } from "./use-window-drag";
import { type ViewItem, ViewSwitch } from "./ViewSwitch";
import { WindowControls } from "./WindowControls";

/** El lienzo (React Flow) va en su propio chunk: la app arranca sin esperarlo. */
const loadCanvas = () => import("@/canvas/Canvas");
const Canvas = lazy(() => loadCanvas().then((m) => ({ default: m.Canvas })));

const VIEWS: ViewItem[] = [
  { id: "chat", action: "viewChat", icon: <ChatIcon className="size-[14px]" /> },
  { id: "canvas", action: "viewCanvas", icon: <CanvasIcon className="size-[14px]" /> },
  { id: "notes", action: "viewNotes", icon: <NotesIcon className="size-[14px]" /> },
  { id: "board", action: "viewBoard", icon: <BoardIcon className="size-[14px]" /> },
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
  // Sin ningún proyecto, en lugar de la Terminal o el Lienzo va la bienvenida, que invita a abrir
  // una carpeta (aunque haya terminales vivas de antes: pasan al primer proyecto que se abra).
  // "Usar una terminal sin proyecto" la oculta hasta que se cierre la app.
  // Notas no depende de los proyectos (usa su propia bóveda): ahí no va la bienvenida, sino la
  // pantalla de Notas, que sin bóveda invita a elegir o crear la carpeta de notas.
  const [skipWelcome, setSkipWelcome] = useState(false);
  const noProjects = useSettingsStore((s) => s.loaded && s.settings.projects.length === 0);
  const welcome = hasBackend() && noProjects && !skipWelcome && view !== "notes";

  // Los chats sin pestaña que te necesitan o terminaron sin que los vieras: número en Chat.
  const chatOnly = useWorkspaceStore((s) => s.chatOnly);
  const sessions = useSessionsStore((s) => s.sessions);
  const doneUnseen = useSessionsStore((s) => s.doneUnseen);
  const chatBadge = sessions.filter(
    (x) =>
      chatOnly[x.id] &&
      !x.exited &&
      (x.agentState === "needsInput" || (x.agentState === "done" && doneUnseen[x.id])),
  ).length;

  const projectName = useSettingsStore(
    (s) => s.settings.projects.find((p) => p.id === s.settings.activeProject)?.name ?? "",
  );

  // Se recuerda la última vista (sin contar Ajustes) para "Vista al entrar: La última".
  useEffect(() => {
    if (view !== "settings") useSettingsStore.getState().update({ lastView: view });
  }, [view]);

  // Con la app ya dibujada, se descargan las vistas pesadas en un momento libre: así el primer
  // cambio al lienzo, a un archivo o a Ajustes no espera la descarga.
  useEffect(
    () =>
      whenIdle(() => {
        void loadCanvas();
        preloadFileEditor();
        preloadNoteEditor();
        preloadSettings();
      }),
    [],
  );

  // Mod+1 a Mod+4 cambian de vista (y cierran Ajustes); Mod+, abre o cierra Ajustes.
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
        className={`grid h-11 flex-none select-none grid-cols-[1fr_auto_1fr] items-center gap-4 bg-navy-975 ${isMac ? "pl-20" : "pl-4"} ${hasBackend() && !isMac ? "pr-0" : "pr-4"}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <BrandMark className="pointer-events-none w-5 flex-none text-ice opacity-90" />
          <span className="-ml-1 flex items-baseline gap-2 font-semibold text-[15.5px] tracking-[-0.035em]">
            Lenz
            {/* Con el tema Belltech: "Lenz × Belltech". */}
            {themeId === "belltech" && (
              <>
                <span className="font-normal text-body text-ice/60">×</span>
                <BelltechLogo className="pointer-events-none h-5 w-auto self-baseline text-ice" />
              </>
            )}
          </span>
        </div>
        <ViewSwitch
          views={VIEWS}
          view={view}
          badges={{ chat: chatBadge }}
          onSelect={(v) => {
            useSettingsDialog.getState().close();
            setView(v);
          }}
        />
        {/* Proyecto activo y, en Windows, los botones de la ventana pegados a la esquina. */}
        <div className="flex min-w-0 items-center gap-3 justify-self-end self-stretch">
          <span className="min-w-0 truncate text-small text-ice/60">{projectName}</span>
          <WindowControls />
        </div>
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
          {welcome ? (
            <NoProjects
              onSkip={() => {
                setSkipWelcome(true);
                setView("canvas");
              }}
            />
          ) : null}
          {!welcome && view === "notes" && <NotesScreen />}
          {!welcome && view === "board" && <BoardScreen />}
          {!welcome && view === "chat" && <ChatScreen />}
          {!welcome && view === "canvas" && (
            <CanvasScreen>
              <Suspense fallback={null}>
                <Canvas />
              </Suspense>
            </CanvasScreen>
          )}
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
