import {
  type ControlPosition,
  type NodeProps,
  NodeResizeControl,
  ResizeControlVariant,
  useStore,
} from "@xyflow/react";
import { useSyncExternalStore } from "react";
import { BrowserView } from "@/browser/BrowserView";
import { browserSession } from "@/browser/browser-session";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { BROWSER_MIN, BROWSER_NODE_HEIGHT, BROWSER_NODE_WIDTH } from "../layout";
import type { BrowserNodeType } from "../types";
import { NodeWindow, StatusChip } from "./NodeWindow";

const SIDES: ControlPosition[] = ["top", "right", "bottom", "left"];
const CORNERS: ControlPosition[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

/** Nodo Navegador (ADR 0015): la página en vivo del navegador que usa el agente. */
export function BrowserNode({ id, data, selected }: NodeProps<BrowserNodeType>) {
  const t = useT();
  const m = t.canvas.browser;
  const width = useStore((s) => s.nodeLookup.get(id)?.width) ?? BROWSER_NODE_WIDTH;
  const height = useStore((s) => s.nodeLookup.get(id)?.height) ?? BROWSER_NODE_HEIGHT;
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  // En modo foco el navegador se ve allá (como las terminales).
  const focused = useCanvasStore((s) => s.focusId === id);
  const session = browserSession(id);
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  const title = snap.title && snap.url !== "about:blank" ? snap.title : data.title;

  return (
    <NodeWindow
      id={id}
      kind="browser"
      title={title}
      selected={selected}
      width={width}
      height={height}
      status={
        snap.control ? (
          <StatusChip tone="idle">{m.yours}</StatusChip>
        ) : snap.loading ? (
          <StatusChip tone="run">{m.loading}</StatusChip>
        ) : null
      }
      onClose={() => removeNodes([id])}
      closeLabel={m.delete}
      overlay={
        <>
          {SIDES.map((side) => (
            <NodeResizeControl
              key={side}
              position={side}
              variant={ResizeControlVariant.Line}
              className="lenz-node-edge"
              {...BROWSER_MIN}
            />
          ))}
          {CORNERS.map((corner) => (
            <NodeResizeControl
              key={corner}
              position={corner}
              className="lenz-node-corner"
              style={{ background: "transparent", border: "none" }}
              {...BROWSER_MIN}
            >
              {corner === "bottom-right" && (
                <svg viewBox="0 0 12 12" className="lenz-node-grip size-full" aria-hidden="true">
                  <path d="M11 4 4 11M11 8 8 11" />
                </svg>
              )}
            </NodeResizeControl>
          ))}
        </>
      }
    >
      {focused ? (
        <div className="grid min-h-0 flex-1 place-items-center rounded-b-xl bg-navy-950 text-ice/60 text-xs">
          {m.focused}
        </div>
      ) : (
        <BrowserView id={id} />
      )}
    </NodeWindow>
  );
}
