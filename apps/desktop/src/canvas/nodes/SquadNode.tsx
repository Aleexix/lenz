import { type NodeProps, NodeToolbar, Position } from "@xyflow/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { SQUAD_COLORS } from "../layout";
import type { SquadNodeType } from "../types";

/**
 * Grupo (squad): solo identifica. Un marco de color con nombre que envuelve a sus nodos
 * y se ajusta solo cuando entran, salen o se mueven.
 */
export function SquadNode({ id, data, selected }: NodeProps<SquadNodeType>) {
  const t = useT();
  const patchData = useCanvasStore((s) => s.patchData);
  const ungroup = useCanvasStore((s) => s.ungroup);
  const [palette, setPalette] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  // Recién creado: el cursor queda en el nombre para escribirlo.
  useEffect(() => {
    if (!data.editTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
    patchData(id, "squad", { editTitle: false });
  }, [data.editTitle, id, patchData]);

  const frame = data.drop
    ? "border-dashed border-(--gc) bg-[color-mix(in_srgb,var(--gc)_12%,transparent)]"
    : selected
      ? "border-(--gc) bg-[color-mix(in_srgb,var(--gc)_5%,transparent)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--gc)_18%,transparent)]"
      : "border-[color-mix(in_srgb,var(--gc)_36%,transparent)] bg-[color-mix(in_srgb,var(--gc)_5%,transparent)]";

  return (
    <div
      className={`relative h-full w-full rounded-[18px] border-[1.5px] transition-[border-color,background-color] ${frame}`}
      style={{ "--gc": data.color } as CSSProperties}
    >
      <div className="squad-drag-handle lenz-squad-head absolute inset-x-0 top-0 flex h-[46px] min-w-0 cursor-grab items-center gap-2 rounded-t-[18px] pr-2 pl-3.5 active:cursor-grabbing">
        <button
          type="button"
          className="nodrag size-3 flex-none cursor-pointer rounded border-0 bg-(--gc) p-0 shadow-[0_0_0_3px_color-mix(in_srgb,var(--gc)_22%,transparent)]"
          aria-label={t.canvas.squad.changeColor}
          title={t.canvas.squad.changeColor}
          onClick={() => setPalette((v) => !v)}
        />
        <input
          ref={titleRef}
          className="nodrag min-w-4 rounded border-0 bg-transparent p-0 font-semibold text-ice text-sm tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-electric-400"
          value={data.title}
          size={Math.max(4, data.title.length + 1)}
          aria-label={t.canvas.squad.nameLabel}
          spellCheck={false}
          onChange={(e) => patchData(id, "squad", { title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
      </div>

      {palette && (
        <div className="nodrag lenz-squad-head absolute top-11 left-2 z-[5] flex gap-1.5 rounded-[9px] border border-electric-400/30 bg-navy-900 p-[7px] shadow-[0_12px_30px_rgba(0,0,0,0.5)]">
          {SQUAD_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={t.canvas.squad.color(color)}
              className={`size-5 cursor-pointer rounded-md border-2 p-0 ${color === data.color ? "border-ice" : "border-transparent"}`}
              style={{ background: color }}
              onClick={() => {
                patchData(id, "squad", { color });
                setPalette(false);
              }}
            />
          ))}
        </div>
      )}

      {data.members.length === 0 && (
        <div className="absolute inset-x-5 top-[58px] bottom-5 grid place-items-center rounded-xl border-[1.5px] border-[color-mix(in_srgb,var(--gc)_35%,transparent)] border-dashed p-2.5 text-center text-ice/35 text-xs">
          {t.canvas.squad.empty}
        </div>
      )}

      <NodeToolbar isVisible={selected} position={Position.Top}>
        <div className="flex items-center gap-[3px] rounded-[10px] border border-electric-400/30 bg-navy-900/95 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
          <span className="max-w-60 truncate px-2 text-ice/60 text-xs">{data.title}</span>
          <button
            type="button"
            className="cursor-pointer rounded-[7px] px-2.5 py-[5px] text-xs hover:bg-navy-800"
            onClick={() => ungroup(id)}
          >
            {t.canvas.squad.ungroup}
          </button>
        </div>
      </NodeToolbar>
    </div>
  );
}
