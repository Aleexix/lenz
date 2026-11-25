import { Handle, Position } from "@xyflow/react";
import { type ReactNode, useContext } from "react";
import {
  ChartIcon,
  CloseIcon,
  ExpandIcon,
  NoteIcon,
  TaskIcon,
  TerminalIcon,
  TimerIcon,
} from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { FlowHighlightContext } from "../flow-highlight";
import type { ContentKind } from "../types";

export const KIND_ICON: Record<ContentKind, (props: { className?: string }) => ReactNode> = {
  terminal: TerminalIcon,
  task: TaskIcon,
  note: NoteIcon,
  timer: TimerIcon,
  metrics: ChartIcon,
};

/** Color de acento de cada tipo de nodo. */
const KIND_TONE: Record<ContentKind, string> = {
  terminal: "text-electric-400 bg-electric-400/15",
  task: "text-ok bg-ok/15",
  note: "text-warn bg-warn/15",
  timer: "text-[#7fe0f0] bg-[#7fe0f0]/15",
  metrics: "text-[#c792ff] bg-[#c792ff]/15",
};

export function KindBadge({ kind, className = "" }: { kind: ContentKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <span
      className={`grid size-5 flex-none place-items-center rounded-md ${KIND_TONE[kind]} ${className}`}
    >
      <Icon className="size-3.5" />
    </span>
  );
}

type NodeWindowProps = {
  id: string;
  kind: ContentKind;
  title: string;
  selected: boolean;
  width: number;
  height?: number;
  /** Chip de estado a la derecha del título. */
  status?: ReactNode;
  /** Terminado: el borde se pone verde. */
  complete?: boolean;
  onClose?: () => void;
  closeLabel?: string;
  /** Debajo de los puertos (p. ej. los controles para cambiar el tamaño): conectar gana. */
  overlay?: ReactNode;
  children: ReactNode;
};

/**
 * Marco "ventana" común a los nodos que se conectan: barra de título para arrastrar,
 * puertos invisibles a los lados y el "+" para crear el siguiente nodo.
 */
export function NodeWindow({
  id,
  kind,
  title,
  selected,
  width,
  height,
  status,
  complete = false,
  onClose,
  closeLabel,
  overlay,
  children,
}: NodeWindowProps) {
  const t = useT();
  const setFocus = useCanvasStore((s) => s.setFocus);
  const hasOutgoing = useCanvasStore((s) => s.edges.some((e) => e.source === id));
  const highlight = useContext(FlowHighlightContext);
  const dimmed = highlight.active && !highlight.nodes.has(id);

  return (
    <div
      className={`lenz-node relative flex flex-col rounded-xl border bg-navy-900 text-[12.5px] shadow-[0_12px_30px_rgba(0,0,0,0.38)] transition-[border-color,box-shadow,opacity,filter] duration-200 motion-reduce:transition-none ${dimmed ? "opacity-30 saturate-50" : ""} ${
        selected
          ? "border-electric-400 shadow-[0_0_0_3px_rgba(91,155,255,0.25),0_12px_30px_rgba(0,0,0,0.38)]"
          : complete
            ? "border-ok/55 hover:border-ok"
            : "border-navy-800 hover:border-electric-400/40"
      }`}
      style={{ width, height }}
    >
      {/* La barra de título es el único lugar desde donde se arrastra el nodo. */}
      <div className="node-drag-handle flex min-w-0 cursor-grab items-center gap-2 border-navy-800 border-b px-2.5 py-2 active:cursor-grabbing">
        <KindBadge kind={kind} />
        <span className="flex-none font-mono text-[10px] text-ice/35 uppercase tracking-[0.08em]">
          {t.canvas.kinds[kind]}
        </span>
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        {status}
        <button
          type="button"
          className="nodrag flex-none rounded-md p-1 text-ice/35 hover:bg-ice/10 hover:text-ice"
          title={t.canvas.node.openBigTitle}
          aria-label={t.canvas.node.openBig}
          onClick={() => setFocus(id)}
        >
          <ExpandIcon className="size-3.5" />
        </button>
        {onClose && (
          <button
            type="button"
            className="nodrag flex-none rounded-md p-1 text-ice/35 hover:bg-ice/10 hover:text-ice"
            title={closeLabel ?? t.canvas.node.delete}
            aria-label={closeLabel ?? t.canvas.node.delete}
            onClick={onClose}
          >
            <CloseIcon className="size-3.5" />
          </button>
        )}
      </div>

      {children}

      {overlay}
      <Handle type="target" position={Position.Left} className="lenz-port lenz-port-in" />
      <Handle type="source" position={Position.Right} className="lenz-port lenz-port-out" />
      {!hasOutgoing && <NextStub nodeId={id} />}
    </div>
  );
}

/** Línea corta con un "+" en la salida de un nodo sin conexiones salientes. */
function NextStub({ nodeId }: { nodeId: string }) {
  const t = useT();
  const openMenu = useCanvasStore((s) => s.openMenu);
  return (
    <div className="lenz-stub pointer-events-none absolute top-1/2 left-full z-[1] flex -translate-y-1/2 items-center">
      <i className="block h-0.5 w-[46px] bg-(--edge)" />
      <button
        type="button"
        className="nodrag nopan pointer-events-auto grid size-[26px] place-items-center rounded-md border-2 border-(--edge) bg-navy-950 text-ice/60 hover:border-electric-400 hover:text-electric-400"
        title={t.canvas.node.addNext}
        aria-label={t.canvas.node.addNext}
        onClick={(e) =>
          openMenu({ clientX: e.clientX, clientY: e.clientY, place: { kind: "after", nodeId } })
        }
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </div>
  );
}

/** Chip de estado con punto de color. */
export function StatusChip({
  tone,
  children,
}: {
  tone: "run" | "done" | "idle";
  children: ReactNode;
}) {
  const tones = {
    run: "text-electric-400 border-electric-400/45",
    done: "text-ok border-ok/45",
    idle: "text-ice/35 border-navy-800",
  };
  return (
    <span
      className={`flex flex-none items-center gap-1.5 rounded-full border px-[7px] py-0.5 font-mono text-[10px] whitespace-nowrap ${tones[tone]}`}
    >
      <span
        className={`size-1.5 rounded-full bg-current ${tone === "run" ? "animate-pulse motion-reduce:animate-none" : ""}`}
      />
      {children}
    </span>
  );
}
