import type { ReactNode } from "react";
import { GroupIcon, RedoIcon, UndoIcon } from "@/components/ui/icons";
import { modLabel } from "@/lib/platform";
import { useCanvasStore } from "@/stores/canvas-store";
import { KIND_ICON } from "./nodes/NodeWindow";
import { KIND_LABEL } from "./relations";
import type { ContentKind } from "./types";

type CanvasDockProps = {
  onCreate: (kind: ContentKind) => void;
  onGroup: () => void;
};

const ITEMS: { kind: ContentKind; key: string }[] = [
  { kind: "terminal", key: "T" },
  { kind: "task", key: "A" },
  { kind: "note", key: "N" },
];

/** Barra flotante para crear nodos y agrupar la selección. */
export function CanvasDock({ onCreate, onGroup }: CanvasDockProps) {
  const canUndo = useCanvasStore((s) => s.canUndo);
  const canRedo = useCanvasStore((s) => s.canRedo);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  return (
    <div className="absolute bottom-4 left-1/2 z-[6] flex -translate-x-1/2 gap-[3px] rounded-xl border border-electric-400/30 bg-navy-900/95 p-1 shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
      {ITEMS.map(({ kind, key }) => {
        const Icon = KIND_ICON[kind];
        return (
          <DockButton
            key={kind}
            label={`Nueva ${KIND_LABEL[kind].toLowerCase()}`}
            shortcut={key}
            onClick={() => onCreate(kind)}
          >
            <Icon className="size-[18px]" />
          </DockButton>
        );
      })}
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      <DockButton label="Agrupar selección" shortcut="G" onClick={onGroup}>
        <GroupIcon className="size-[18px]" />
      </DockButton>
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      <DockButton label={`Deshacer (${modLabel("Z")})`} onClick={undo} disabled={!canUndo}>
        <UndoIcon className="size-[18px]" />
      </DockButton>
      <DockButton label={`Rehacer (${modLabel("Shift Z")})`} onClick={redo} disabled={!canRedo}>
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
  onClick: () => void;
  children: ReactNode;
};

function DockButton({ label, shortcut, disabled, onClick, children }: DockButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="group relative grid size-10 cursor-pointer place-items-center rounded-[9px] border-0 bg-transparent text-ice/65 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:text-ice/25 disabled:hover:bg-transparent"
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      onClick={onClick}
    >
      {children}
      {shortcut && (
        <kbd className="absolute right-[3px] bottom-0.5 font-mono text-[8.5px] text-ice/35">
          {shortcut}
        </kbd>
      )}
      <span className="pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 rounded-md border border-electric-400/30 bg-navy-900 px-2 py-[3px] text-[11.5px] whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {label}
      </span>
    </button>
  );
}
