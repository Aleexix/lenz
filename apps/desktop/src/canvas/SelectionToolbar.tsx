import { NodeToolbar, Position } from "@xyflow/react";
import { useShallow } from "zustand/react/shallow";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { isContent, isSquad } from "./types";

/** Barra sobre una selección de varios nodos: agrupar, sacar del grupo o eliminar. */
export function SelectionToolbar() {
  const t = useT();
  const ids = useCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.selected && isContent(n)).map((n) => n.id)),
  );
  const inSquad = useCanvasStore((s) =>
    s.nodes.some((n) => isSquad(n) && n.data.members.some((id) => ids.includes(id))),
  );
  const groupSelection = useCanvasStore((s) => s.groupSelection);
  const removeFromSquads = useCanvasStore((s) => s.removeFromSquads);
  const removeNodes = useCanvasStore((s) => s.removeNodes);

  if (ids.length < 2) return null;
  const button =
    "flex cursor-pointer items-center gap-1.5 rounded-[7px] border-0 px-[9px] py-[5px] text-xs whitespace-nowrap";

  return (
    <NodeToolbar nodeId={ids} isVisible position={Position.Top} offset={14}>
      <div className="flex gap-[3px] rounded-[10px] border border-electric-400/30 bg-navy-900/95 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
        <span className="flex items-center px-2 text-ice/60 text-xs whitespace-nowrap">
          {ids.length} seleccionados
        </span>
        <button
          type="button"
          className={`${button} bg-electric-600 text-white hover:bg-electric-400 hover:text-navy-975`}
          onClick={groupSelection}
        >
          {t.canvas.selection.group}
          <kbd className="rounded border border-white/30 px-[5px] font-mono text-[10.5px]">G</kbd>
        </button>
        {inSquad && (
          <button
            type="button"
            className={`${button} bg-transparent hover:bg-navy-800`}
            onClick={() => removeFromSquads(ids)}
          >
            {t.canvas.selection.ungroup}
          </button>
        )}
        <button
          type="button"
          className={`${button} bg-transparent hover:bg-navy-800`}
          onClick={() => removeNodes(ids)}
        >
          {t.canvas.selection.delete}
        </button>
      </div>
    </NodeToolbar>
  );
}
