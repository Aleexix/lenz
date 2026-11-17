import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  type InternalNode,
  Position,
  useInternalNode,
} from "@xyflow/react";
import { useContext, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { FlowHighlightContext } from "../flow-highlight";
import { relationLabel } from "../relations";
import { type FlowEdge, isContent, type LenzNode } from "../types";

/** Si el destino queda a menos de esto a la derecha, la línea vuelve por debajo (como n8n). */
const BACKWARD_THRESHOLD = 40;
const BACK_OUT = 30;
const BACK_BELOW = 50;
const BACK_RADIUS = 16;

const bottomOf = (node: InternalNode<LenzNode> | undefined) =>
  node ? node.internals.positionAbsolute.y + (node.measured.height ?? 0) : 0;

/** Polilínea con esquinas redondeadas. */
function roundedPath(points: [number, number][], radius: number) {
  const [first] = points;
  if (!first) return "";
  let d = `M ${first[0]} ${first[1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    if (!prev || !cur || !next) continue;
    const r = Math.min(
      radius,
      Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) / 2,
      Math.hypot(next[0] - cur[0], next[1] - cur[1]) / 2,
    );
    const towards = (from: [number, number], dist: number) => {
      const len = Math.hypot(from[0] - cur[0], from[1] - cur[1]) || 1;
      return [
        cur[0] + ((from[0] - cur[0]) / len) * dist,
        cur[1] + ((from[1] - cur[1]) / len) * dist,
      ];
    };
    const [ax, ay] = towards(prev, r);
    const [bx, by] = towards(next, r);
    d += ` L ${ax} ${ay} Q ${cur[0]} ${cur[1]} ${bx} ${by}`;
  }
  const last = points[points.length - 1];
  if (last) d += ` L ${last[0]} ${last[1]}`;
  return d;
}

/** Conexión neutra y estática al estilo n8n, con el nombre de la relación en el medio. */
export function FlowEdgeView({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  selected,
  data,
}: EdgeProps<FlowEdge>) {
  const t = useT();
  const sourceNode = useInternalNode<LenzNode>(source);
  const targetNode = useInternalNode<LenzNode>(target);
  const openMenu = useCanvasStore((s) => s.openMenu);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
  const renameEdge = useCanvasStore((s) => s.renameEdge);
  const [editing, setEditing] = useState(false);
  const highlight = useContext(FlowHighlightContext);
  const lit = highlight.active && highlight.edges.has(id);
  const dimmed = highlight.active && !lit;

  let path: string;
  let labelX: number;
  let labelY: number;
  if (targetX - sourceX >= BACKWARD_THRESHOLD) {
    [path, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition: Position.Right,
      targetX,
      targetY,
      targetPosition: Position.Left,
    });
  } else {
    const below = Math.max(bottomOf(sourceNode), bottomOf(targetNode)) + BACK_BELOW;
    path = roundedPath(
      [
        [sourceX, sourceY],
        [sourceX + BACK_OUT, sourceY],
        [sourceX + BACK_OUT, below],
        [targetX - BACK_OUT, below],
        [targetX - BACK_OUT, targetY],
        [targetX, targetY],
      ],
      BACK_RADIUS,
    );
    labelX = (sourceX + targetX) / 2;
    labelY = below;
  }

  const from = sourceNode?.internals.userNode;
  const to = targetNode?.internals.userNode;
  const relation =
    from && to && isContent(from) && isContent(to) ? relationLabel(t, from.type, to.type) : "";
  const custom = data?.label ?? "";
  const label = custom || relation || t.canvas.edge.placeholder;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={20}
        className={`lenz-edge ${selected ? "lenz-edge-selected" : ""} ${lit ? "lenz-edge-lit" : ""} ${dimmed ? "lenz-edge-dim" : ""}`}
      />
      <EdgeLabelRenderer>
        <div
          className={`lenz-edge-label nodrag nopan group/label absolute flex items-center transition-opacity duration-200 ${dimmed ? "opacity-25" : ""} gap-[5px] rounded-md border bg-navy-900 py-[3px] pr-[3px] pl-2 font-mono text-[10.5px] whitespace-nowrap shadow-[0_2px_8px_rgba(0,0,0,0.22)] ${selected ? "border-electric-400 text-ice" : "border-navy-800 text-ice/60 hover:border-electric-400 hover:text-ice"}`}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          {editing ? (
            <LabelEditor
              initial={custom || relation}
              placeholder={relation || t.canvas.edge.placeholder}
              onDone={(value) => {
                setEditing(false);
                if (value !== null) renameEdge(id, value === relation ? "" : value);
              }}
            />
          ) : (
            <button
              type="button"
              title={t.canvas.edge.editTitle}
              className={`cursor-text border-0 bg-transparent p-0 font-mono text-[10.5px] text-inherit ${custom ? "italic" : ""}`}
              onDoubleClick={() => setEditing(true)}
            >
              {label}
            </button>
          )}
          <span
            className={`${selected && !editing ? "flex" : "hidden"} ${editing ? "" : "group-hover/label:flex"} gap-[3px]`}
          >
            <button
              type="button"
              className="grid size-[22px] cursor-pointer place-items-center rounded-[5px] border border-navy-800 bg-navy-900 p-0 text-ice/60 leading-none hover:border-electric-400 hover:text-electric-400"
              title={t.canvas.edge.edit}
              aria-label={t.canvas.edge.editLabel}
              onClick={() => setEditing(true)}
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 20h4L19 9l-4-4L4 16z" />
              </svg>
            </button>
            <button
              type="button"
              className="grid size-[22px] cursor-pointer place-items-center rounded-[5px] border border-navy-800 bg-navy-900 p-0 text-sm text-ice/60 leading-none hover:border-electric-400 hover:text-electric-400"
              title={t.canvas.edge.insert}
              aria-label={t.canvas.edge.insert}
              onClick={(e) =>
                openMenu({
                  clientX: e.clientX,
                  clientY: e.clientY,
                  place: { kind: "insert", x: labelX, y: labelY, edgeId: id },
                })
              }
            >
              +
            </button>
            <button
              type="button"
              className="grid size-[22px] cursor-pointer place-items-center rounded-[5px] border border-navy-800 bg-navy-900 p-0 text-sm text-ice/60 leading-none hover:border-err hover:text-err"
              title={t.canvas.edge.remove}
              aria-label={t.canvas.edge.remove}
              onClick={() => onEdgesChange([{ type: "remove", id }])}
            >
              ×
            </button>
          </span>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

type LabelEditorProps = {
  initial: string;
  placeholder: string;
  /** El texto nuevo (vacío = el de la relación), o `null` si se canceló con Esc. */
  onDone: (value: string | null) => void;
};

/** Campo corto en el lugar de la etiqueta: Enter o clic afuera guarda, Esc cancela. */
function LabelEditor({ initial, placeholder, onDone }: LabelEditorProps) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  return (
    <input
      ref={ref}
      value={value}
      placeholder={placeholder}
      maxLength={60}
      size={Math.max(6, value.length + 1)}
      aria-label={t.canvas.edge.textLabel}
      className="nokey min-w-0 border-0 bg-transparent p-0 font-mono text-[10.5px] text-ice outline-none placeholder:text-ice/35"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(value);
        else if (e.key === "Escape") finish(null);
      }}
    />
  );
}
