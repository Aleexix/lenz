import { type ReactNode, type PointerEvent as ReactPointerEvent, useRef } from "react";
import { ActivityPanel } from "@/canvas/panels/ActivityPanel";
import { AgentsPanel } from "@/canvas/panels/AgentsPanel";
import { TasksPanel } from "@/canvas/panels/TasksPanel";
import { Explorer } from "@/explorer/Explorer";
import { FileEditor } from "@/explorer/FileEditor";
import { GitPanel } from "@/git/GitPanel";
import { useT } from "@/i18n/i18n";
import { useCanvasPanelStore } from "@/stores/canvas-panel-store";
import { useExplorerStore } from "@/stores/explorer-store";

/**
 * La vista Lienzo con un panel a la izquierda (se elige en el dock): archivos, git, agentes,
 * tareas o actividad. Los archivos que se abren desde archivos o git van a un editor
 * entre el panel y el lienzo; al cerrar el panel se esconden los dos y el lienzo ocupa todo.
 */
export function CanvasScreen({ children }: { children: ReactNode }) {
  const tx = useT().explorer;
  const panel = useCanvasPanelStore((s) => s.panel);
  const close = useCanvasPanelStore((s) => s.close);
  const hasFiles = useExplorerStore((s) => s.files.length > 0);
  const editorRatio = useExplorerStore((s) => s.editorRatio);
  const setEditorRatio = useExplorerStore((s) => s.setEditorRatio);
  const workRef = useRef<HTMLDivElement>(null);
  const showEditor = hasFiles && (panel === "files" || panel === "git");

  /** Arrastrar el separador entre el editor y el lienzo. */
  const startEditorResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("lenz-resizing-x");
    const move = (ev: PointerEvent) => {
      const box = workRef.current?.getBoundingClientRect();
      if (box) setEditorRatio((ev.clientX - box.left) / box.width);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("lenz-resizing-x");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };

  return (
    <div className="flex h-full min-h-0 bg-navy-950">
      {panel && (
        <div className="w-[264px] flex-none">
          {panel === "files" ? (
            <Explorer onHide={close} usage={false} />
          ) : panel === "git" ? (
            <GitPanel onHide={close} />
          ) : panel === "agents" ? (
            <AgentsPanel onHide={close} />
          ) : panel === "tasks" ? (
            <TasksPanel onHide={close} />
          ) : (
            <ActivityPanel onHide={close} />
          )}
        </div>
      )}
      <div ref={workRef} className="relative flex min-w-0 flex-1">
        {showEditor && (
          <>
            <div className="relative min-w-0 flex-none" style={{ width: `${editorRatio * 100}%` }}>
              <FileEditor />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: separador arrastrable, no una regla visual. */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={tx.resize}
              aria-valuenow={Math.round(editorRatio * 100)}
              tabIndex={-1}
              onPointerDown={startEditorResize}
              className="group relative z-20 -mx-[4px] flex w-[9px] flex-none cursor-col-resize justify-center"
            >
              <span className="h-full w-px bg-navy-800 transition-colors group-hover:bg-electric-400 motion-reduce:transition-none" />
            </div>
          </>
        )}
        <div className="relative min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
