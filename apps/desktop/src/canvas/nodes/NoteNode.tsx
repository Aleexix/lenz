import type { NodeProps } from "@xyflow/react";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { NOTE_NODE_WIDTH } from "../layout";
import { type NoteNodeType, noteTitle } from "../types";
import { NodeWindow } from "./NodeWindow";
import { NoteBody } from "./NoteBody";

export function NoteNode({ id, data, selected }: NodeProps<NoteNodeType>) {
  const t = useT();
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  return (
    <NodeWindow
      id={id}
      kind="note"
      title={noteTitle(data)}
      selected={selected}
      width={NOTE_NODE_WIDTH}
      onClose={() => removeNodes([id])}
      closeLabel={t.canvas.note.delete}
    >
      <NoteBody id={id} data={data} />
    </NodeWindow>
  );
}
