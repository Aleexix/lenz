import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  type InternalNode,
  Position,
  useInternalNode,
} from "@xyflow/react";
import { useCanvasStore } from "@/stores/canvas-store";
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
}: EdgeProps<FlowEdge>) {
  const sourceNode = useInternalNode<LenzNode>(source);
  const targetNode = useInternalNode<LenzNode>(target);
  const openMenu = useCanvasStore((s) => s.openMenu);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);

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
  const label =
    from && to && isContent(from) && isContent(to) ? relationLabel(from.type, to.type) : "";

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={20}
        className={`lenz-edge ${selected ? "lenz-edge-selected" : ""}`}
      />
      <EdgeLabelRenderer>
        <div
          className={`lenz-edge-label nodrag nopan group/label absolute flex items-center gap-[5px] rounded-md border bg-navy-900 py-[3px] pr-[3px] pl-2 font-mono text-[10.5px] whitespace-nowrap shadow-[0_2px_8px_rgba(0,0,0,0.22)] ${selected ? "border-electric-400 text-ice" : "border-navy-800 text-ice/60 hover:border-electric-400 hover:text-ice"}`}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          {label || "conexión"}
          <span className={`${selected ? "flex" : "hidden group-hover/label:flex"} gap-[3px]`}>
            <button
              type="button"
              className="grid size-[22px] cursor-pointer place-items-center rounded-[5px] border border-navy-800 bg-navy-900 p-0 text-sm text-ice/60 leading-none hover:border-electric-400 hover:text-electric-400"
              title="Insertar un nodo en medio"
              aria-label="Insertar un nodo en medio"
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
              title="Quitar conexión"
              aria-label="Quitar conexión"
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
