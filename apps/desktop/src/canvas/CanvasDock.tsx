import type { ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  ActivityIcon,
  AgentsIcon,
  FilesIcon,
  GitIcon,
  GroupIcon,
  RedoIcon,
  TasksIcon,
  UndoIcon,
} from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { KIND_ACTION } from "@/lib/shortcuts";
import { useShortcutLabels } from "@/lib/use-shortcuts";
import { unseenCount, useActivityStore } from "@/stores/activity-store";
import { type CanvasPanel, useCanvasPanelStore } from "@/stores/canvas-panel-store";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { tabStatus } from "@/terminal/tab-status";
import { KIND_ICON } from "./nodes/NodeWindow";
import type { ContentKind } from "./types";

type CanvasDockProps = {
  onCreate: (kind: ContentKind) => void;
  onGroup: () => void;
};

/** Lo que se crea desde el dock. Las notas ya no se crean (las de lienzos viejos se siguen viendo). */
const ITEMS: ContentKind[] = ["terminal", "task", "timer", "metrics"];

/** Barra flotante para crear nodos y agrupar la selección. */
export function CanvasDock({ onCreate, onGroup }: CanvasDockProps) {
  const t = useT();
  const canUndo = useCanvasStore((s) => s.canUndo);
  const canRedo = useCanvasStore((s) => s.canRedo);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const label = useShortcutLabels();
  const panel = useCanvasPanelStore((s) => s.panel);
  const togglePanel = useCanvasPanelStore((s) => s.toggle);
  const unseen = useActivityStore(unseenCount);
  // Con un nodo expandido el dock sigue a la vista, encima del modo foco.
  const focused = useCanvasStore((s) => s.focusId !== null);
  const setFocus = useCanvasStore((s) => s.setFocus);
  // Terminales de este lienzo cuyo agente te espera.
  const terminalIds = useCanvasStore(
    useShallow((s) => s.nodes.flatMap((n) => (n.type === "terminal" ? [n.data.sessionId] : []))),
  );
  const waiting = useSessionsStore(
    (s) =>
      s.sessions.filter((x) => terminalIds.includes(x.id) && tabStatus(x) === "needsInput").length,
  );
  const panels: { id: CanvasPanel; icon: ReactNode; badge?: number; tone?: "warn" }[] = [
    { id: "files", icon: <FilesIcon className="size-[18px]" /> },
    { id: "git", icon: <GitIcon className="size-[18px]" /> },
    { id: "agents", icon: <AgentsIcon className="size-[18px]" />, badge: waiting, tone: "warn" },
    { id: "tasks", icon: <TasksIcon className="size-[18px]" /> },
    {
      id: "activity",
      icon: <ActivityIcon className="size-[18px]" />,
      badge: panel === "activity" ? 0 : unseen,
    },
  ];
  return (
    <div
      className={`absolute bottom-4 left-1/2 ${focused ? "z-[31]" : "z-[6]"} flex -translate-x-1/2 gap-[3px] rounded-xl border border-electric-400/30 bg-navy-900/95 p-1 shadow-pop`}
    >
      {ITEMS.map((kind) => {
        const Icon = KIND_ICON[kind];
        const action = KIND_ACTION[kind];
        return (
          <DockButton
            key={kind}
            label={t.canvas.newKind[kind]}
            shortcut={action ? label(action) : undefined}
            onClick={() => {
              // Lo nuevo aparece en el lienzo: se sale del foco para verlo.
              if (focused) setFocus(null);
              onCreate(kind);
            }}
          >
            <Icon className="size-[18px]" />
          </DockButton>
        );
      })}
      <span className="mx-[3px] my-1 w-px bg-electric-400/20" />
      {panels.map((p) => (
        <DockButton
          key={p.id}
          label={
            p.badge
              ? `${t.canvas.dock[p.id]} · ${p.tone === "warn" ? t.canvas.agentsPanel.needs(p.badge) : t.canvas.dock.unseen(p.badge)}`
              : t.canvas.dock[p.id]
          }
          pressed={panel === p.id}
          badge={p.badge}
          badgeTone={p.tone}
          onClick={() => togglePanel(p.id)}
        >
          {p.icon}
        </DockButton>
      ))}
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
  /** Número en la esquina (novedades, agentes que te esperan); 0 no muestra nada. */
  badge?: number;
  badgeTone?: "warn";
  onClick: () => void;
  children: ReactNode;
};

function DockButton({
  label,
  shortcut,
  disabled,
  pressed,
  badge = 0,
  badgeTone,
  onClick,
  children,
}: DockButtonProps) {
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
      {badge > 0 && (
        <span
          aria-hidden
          className={`absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 font-semibold text-[10px] leading-none ${badgeTone === "warn" ? "bg-warn text-navy-950" : "bg-electric-400 text-navy-950"}`}
        >
          {badge > 9 ? "9+" : badge}
        </span>
      )}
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
