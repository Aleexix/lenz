import type { ReactNode } from "react";
import { FilesIcon, GroupIcon, RedoIcon, UndoIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { KIND_ACTION } from "@/lib/shortcuts";
import { useShortcutLabels } from "@/lib/use-shortcuts";
import { useCanvasStore } from "@/stores/canvas-store";
import { useExplorerStore } from "@/stores/explorer-store";
import { KIND_ICON } from "./nodes/NodeWindow";
import type { ContentKind } from "./types";

type CanvasDockProps = {
  onCreate: (kind: ContentKind) => void;
  onGroup: () => void;
};

const ITEMS: ContentKind[] = ["terminal", "task", "note", "timer", "metrics"];

/** Barra flotante para crear nodos y agrupar la selección. */
export function CanvasDock({ onCreate, onGroup }: CanvasDockProps) {
  const t = useT();
  const canUndo = useCanvasStore((s) => s.canUndo);
  const canRedo = useCanvasStore((s) => s.canRedo);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const label = useShortcutLabels();
  const filesOpen = useExplorerStore((s) => s.canvasExplorerOpen);
  const toggleFiles = useExplorerStore((s) => s.toggleCanvasExplorer);
  return (
    <div className="absolute bottom-4 left-1/2 z-[6] flex -translate-x-1/2 gap-[3px] rounded-xl border border-electric-400/30 bg-navy-900/95 p-1 shadow-pop">
      {ITEMS.map((kind) => {
        const Icon = KIND_ICON[kind];
        const action = KIND_ACTION[kind];
        return (
          <DockButton
            key={kind}
            label={t.canvas.newKind[kind]}
            shortcut={action ? label(action) : undefined}
            onClick={() => onCreate(kind)}
          >
            <Icon className="size-[18px]" />
          </DockButton>
        );
      })}
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      <DockButton label={t.explorer.toggle} pressed={filesOpen} onClick={toggleFiles}>
        <FilesIcon className="size-[18px]" />
      </DockButton>
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      <DockButton label={t.canvas.dock.group} shortcut={label("group")} onClick={onGroup}>
        <GroupIcon className="size-[18px]" />
      </DockButton>
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      <DockButton label={t.canvas.dock.undo(label("undo"))} onClick={undo} disabled={!canUndo}>
        <UndoIcon className="size-[18px]" />
      </DockButton>
      <DockButton label={t.canvas.dock.redo(label("redo"))} onClick={redo} disabled={!canRedo}>
        <RedoIcon className="size-[18px]" />
      </DockButton>
    </div>
  );
}

type DockButtonProps = {
  label: string;
  /** Tecla sola que lo activa (se muestra en la esquina). */
  shortcut?: string;
  disabled?: boolean;
  /** Botón que abre y cierra algo: marcado mientras está abierto. */
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function DockButton({ label, shortcut, disabled, pressed, onClick, children }: DockButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      className="group relative grid size-10 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-ice/70 hover:bg-navy-800 hover:text-ice aria-pressed:bg-electric-400/15 aria-pressed:text-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:text-ice/25 disabled:hover:bg-transparent"
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      onClick={onClick}
    >
      {children}
      {shortcut && (
        <kbd className="absolute right-[3px] bottom-0.5 font-mono text-micro text-ice/60">
          {shortcut}
        </kbd>
      )}
      <span className="pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 rounded-md border border-electric-400/30 bg-navy-900 px-2 py-[3px] text-caption whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {label}
      </span>
    </button>
  );
}
