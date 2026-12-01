import { lazy, type PointerEvent, Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { NotesIcon } from "@/components/ui/icons";
import { Toast } from "@/components/ui/Toast";
import { useT } from "@/i18n/i18n";
import { hasBackend, onNotesChanged } from "@/lib/ipc";
import { isShortcut } from "@/lib/use-shortcuts";
import { NOTES_SIDEBAR } from "@/settings/persistence";
import { useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import { NoteTree } from "./NoteTree";
import { QuickOpen } from "./QuickOpen";

/** El editor (CodeMirror) va en su propio chunk, como el del explorador. */
const loadEditor = () => import("./NoteEditorView");
const NoteEditorView = lazy(() => loadEditor().then((m) => ({ default: m.NoteEditorView })));

/** Descarga el editor de notas por adelantado (en un momento libre). */
export const preloadNoteEditor = () => void loadEditor();

/**
 * Vista Notas: el árbol de la bóveda a la izquierda (se puede ensanchar u ocultar) y las notas
 * abiertas en pestañas a la derecha. Sin bóveda, invita a elegir o crear la carpeta.
 */
export function NotesScreen() {
  const vault = useSettingsStore((s) => s.settings.notesVault);
  const loaded = useSettingsStore((s) => s.loaded);
  const showTree = useSettingsStore((s) => s.settings.notesSidebar);
  const savedWidth = useSettingsStore((s) => s.settings.notesSidebarWidth);
  const update = useSettingsStore((s) => s.update);
  /** Ancho mientras se arrastra el borde (se guarda en los ajustes al soltar). */
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const width = dragWidth ?? savedWidth;

  // La bóveda de los ajustes (al entrar o si cambia desde Ajustes).
  // biome-ignore lint/correctness/useExhaustiveDependencies: se recarga solo cuando cambia la bóveda.
  useEffect(() => {
    if (loaded) void useNotesStore.getState().load();
  }, [vault, loaded]);

  // Cambios en disco (Lenz, Obsidian, un agente): los avisa el daemon. Al volver a la ventana
  // se relee también, por si el daemon se reinició mientras tanto.
  useEffect(() => {
    if (!vault || !hasBackend()) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void onNotesChanged((changedVault, paths) => {
      if (changedVault === useNotesStore.getState().vault) {
        useNotesStore.getState().changed(paths);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    const onFocus = () => {
      const { refresh, checkDisk, active } = useNotesStore.getState();
      void refresh();
      if (active) void checkDisk(active);
    };
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [vault]);

  // Mod+O busca una nota, Mod+N crea una y Mod+G abre el grafo (atajos de la vista Notas).
  useEffect(() => {
    if (!vault) return;
    const onKey = (e: KeyboardEvent) => {
      const store = useNotesStore.getState();
      if (isShortcut(e, "notesQuickOpen")) {
        e.preventDefault();
        store.setQuickOpen(!store.quickOpen);
      } else if (isShortcut(e, "notesNew")) {
        e.preventDefault();
        void store.createNote();
      } else if (isShortcut(e, "notesGraph")) {
        e.preventDefault();
        if (store.graphOpen) store.closeGraph();
        else store.setGraphOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [vault]);

  const startResize = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = width;
    let last = start;
    const onMove = (ev: globalThis.PointerEvent) => {
      last = Math.round(
        Math.min(NOTES_SIDEBAR.max, Math.max(NOTES_SIDEBAR.min, start + ev.clientX - startX)),
      );
      setDragWidth(last);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      update({ notesSidebarWidth: last });
      setDragWidth(null);
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (!loaded) return null;
  if (!vault) return <NoVault />;
  return (
    <div className="relative flex h-full min-w-0">
      {showTree && (
        <div className="relative flex-none" style={{ width }}>
          <NoteTree vault={vault} onHide={() => update({ notesSidebar: false })} />
          <ResizeHandle
            width={width}
            onPointerDown={startResize}
            onStep={(step) =>
              update({
                notesSidebarWidth: Math.min(
                  NOTES_SIDEBAR.max,
                  Math.max(NOTES_SIDEBAR.min, width + step),
                ),
              })
            }
            onReset={() => update({ notesSidebarWidth: NOTES_SIDEBAR.normal })}
          />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <Suspense fallback={<div className="h-full bg-navy-950" />}>
          <NoteEditorView />
        </Suspense>
      </div>
      <QuickOpen />
      <Toast />
    </div>
  );
}

/** Borde del árbol: se arrastra para cambiar el ancho (o con las flechas); doble clic lo repone. */
function ResizeHandle({
  width,
  onPointerDown,
  onStep,
  onReset,
}: {
  width: number;
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  onStep: (step: number) => void;
  onReset: () => void;
}) {
  const t = useT().notes;
  return (
    // biome-ignore lint/a11y/useSemanticElements: un separador que se arrastra no tiene elemento propio.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.treeWidth}
      aria-valuemin={NOTES_SIDEBAR.min}
      aria-valuemax={NOTES_SIDEBAR.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          onStep(e.key === "ArrowLeft" ? -16 : 16);
        }
      }}
      className="group absolute top-0 -right-[3px] bottom-0 z-10 w-[6px] cursor-col-resize focus-visible:outline-none"
    >
      <span className="absolute inset-y-0 left-[2px] w-[2px] bg-electric-400 opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-100 motion-reduce:transition-none" />
    </div>
  );
}

/** Sin carpeta de notas: elegir una (p. ej. una bóveda de Obsidian) o crear una nueva. */
function NoVault() {
  const t = useT().notes;
  const chooseVault = useNotesStore((s) => s.chooseVault);
  const createVault = useNotesStore((s) => s.createVault);
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex max-w-[440px] flex-col items-center gap-4 text-center">
        <span className="grid size-12 place-items-center rounded-xl border border-navy-800 bg-navy-900 text-electric-400">
          <NotesIcon className="size-6" />
        </span>
        <h2 className="m-0 font-semibold text-ice text-lg tracking-[-0.02em]">{t.emptyTitle}</h2>
        <p className="m-0 text-balance text-body text-ice/60 leading-relaxed">{t.emptyBody}</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button disabled={!hasBackend()} onClick={() => void chooseVault()}>
            {t.choose}
          </Button>
          <Button variant="ghost" disabled={!hasBackend()} onClick={() => void createVault()}>
            {t.create}
          </Button>
        </div>
      </div>
    </div>
  );
}
