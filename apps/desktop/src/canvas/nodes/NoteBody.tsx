import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import type { NoteNodeData } from "../types";

type NoteBodyProps = {
  id: string;
  data: NoteNodeData;
  /** `big`: dentro del modo foco. */
  size?: "node" | "big";
};

/** Contenido de una nota: texto libre. Se usa en el nodo y en el foco. */
export function NoteBody({ id, data, size = "node" }: NoteBodyProps) {
  const t = useT();
  const patchData = useCanvasStore((s) => s.patchData);
  const big = size === "big";
  return (
    <textarea
      className={`nodrag nowheel lenz-scroll w-full flex-1 resize-none border-0 bg-transparent leading-[1.55] outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-electric-400)_45%,transparent)] placeholder:text-ice/60 ${big ? "min-h-0 p-5 text-[15px]" : "min-h-[96px] px-3 py-2.5 text-body"}`}
      placeholder={t.canvas.note.placeholder}
      aria-label={t.canvas.note.label}
      value={data.text}
      rows={big ? undefined : 4}
      onChange={(e) => patchData(id, "note", { text: e.target.value })}
    />
  );
}
