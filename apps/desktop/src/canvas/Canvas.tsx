import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  MiniMap,
  type OnConnectEnd,
  type OnNodeDrag,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/app/EmptyState";
import { Button } from "@/components/ui/Button";
import { hasBackend } from "@/lib/ipc";
import { nodeSize, useCanvasStore } from "@/stores/canvas-store";
import "./canvas.css";
import { CanvasDock } from "./CanvasDock";
import { CanvasToast } from "./CanvasToast";
import { FocusView } from "./FocusView";
import { SNAP, SQUAD_PAD, SQUAD_TOP } from "./layout";
import { edgeTypes, nodeTypes } from "./node-types";
import { QuickMenu } from "./QuickMenu";
import { SelectionToolbar } from "./SelectionToolbar";
import { type ContentKind, isContent, isSquad, type LenzNode } from "./types";

/** Lienzo de flujo: terminales, tareas y notas conectadas, agrupables en squads. */
export function Canvas() {
  return (
    <ReactFlowProvider>
      <FlowCanvas />
    </ReactFlowProvider>
  );
}

/** Marco de un grupo sin los nodos que se arrastran (para saber si el puntero está encima). */
type SquadFrame = { id: string; x: number; y: number; width: number; height: number };

const DROP_MARGIN = 30;

/** ¿El evento viene de un campo de texto o de una terminal? Entonces no es un atajo. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select, .xterm") !== null);

const SHORTCUT_KIND: Record<string, ContentKind> = { t: "terminal", a: "task", n: "note" };

function FlowCanvas() {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const viewport = useCanvasStore((s) => s.viewport);
  const onNodesChange = useCanvasStore((s) => s.onNodesChange);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
  const connect = useCanvasStore((s) => s.connect);
  const setViewport = useCanvasStore((s) => s.setViewport);
  const openMenu = useCanvasStore((s) => s.openMenu);
  const closeMenu = useCanvasStore((s) => s.closeMenu);
  const createAt = useCanvasStore((s) => s.createAt);
  const setDragPreview = useCanvasStore((s) => s.setDragPreview);
  const commitDrop = useCanvasStore((s) => s.commitDrop);
  const groupSelection = useCanvasStore((s) => s.groupSelection);
  const setFocus = useCanvasStore((s) => s.setFocus);
  const { screenToFlowPosition } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);
  const [connecting, setConnecting] = useState(false);
  const frames = useRef<SquadFrame[]>([]);
  const dropTarget = useRef<string | null>(null);

  /** Centro visible del lienzo, en coordenadas del lienzo. */
  const center = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }, [screenToFlowPosition]);

  const createInCenter = useCallback(
    (kind: ContentKind) => {
      const c = center();
      createAt(kind, { kind: "point", x: c.x, y: c.y - 100 });
    },
    [center, createAt],
  );

  // Atajos de una tecla (sin modificadores) mientras no se escribe en ningún lado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      const kind = SHORTCUT_KIND[key];
      if (kind) {
        e.preventDefault();
        createInCenter(kind);
      } else if (key === "g") {
        e.preventDefault();
        groupSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createInCenter, groupSelection]);

  const onConnectEnd: OnConnectEnd = (event, state) => {
    setConnecting(false);
    // Una conexión soltada en el vacío abre el menú para crear el nodo y conectarlo.
    if (state.isValid || !state.fromNode || state.fromHandle?.type !== "source") return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    const p = screenToFlowPosition({ x: point.clientX, y: point.clientY });
    openMenu({
      clientX: point.clientX,
      clientY: point.clientY,
      place: { kind: "drop", x: p.x, y: p.y, from: state.fromNode.id },
    });
  };

  const onNodeDragStart: OnNodeDrag<LenzNode> = (_e, _node, dragged) => {
    const ids = new Set(dragged.map((n) => n.id));
    const all = useCanvasStore.getState().nodes;
    frames.current = all.filter(isSquad).map((squad) => {
      const others = squad.data.members
        .filter((id) => !ids.has(id))
        .map((id) => all.find((n) => n.id === id))
        .filter((n): n is LenzNode => n !== undefined);
      if (others.length === 0) {
        const { width, height } = nodeSize(squad);
        return { id: squad.id, ...squad.position, width, height };
      }
      let x0 = Number.POSITIVE_INFINITY;
      let y0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let y1 = Number.NEGATIVE_INFINITY;
      for (const n of others) {
        const { width, height } = nodeSize(n);
        x0 = Math.min(x0, n.position.x);
        y0 = Math.min(y0, n.position.y);
        x1 = Math.max(x1, n.position.x + width);
        y1 = Math.max(y1, n.position.y + height);
      }
      return {
        id: squad.id,
        x: x0 - SQUAD_PAD,
        y: y0 - SQUAD_TOP,
        width: x1 - x0 + SQUAD_PAD * 2,
        height: y1 - y0 + SQUAD_TOP + SQUAD_PAD,
      };
    });
    dropTarget.current = null;
  };

  const onNodeDrag: OnNodeDrag<LenzNode> = (event, _node, dragged) => {
    // Al arrastrar un grupo entero no hay nada que soltar dentro de otro.
    if (dragged.some(isSquad)) return;
    const ids = dragged.filter(isContent).map((n) => n.id);
    const point = "touches" in event ? event.touches[0] : event;
    if (!point) return;
    const p = screenToFlowPosition({ x: point.clientX, y: point.clientY });
    let best: string | null = null;
    let bestArea = Number.POSITIVE_INFINITY;
    for (const f of frames.current) {
      const inside =
        p.x >= f.x - DROP_MARGIN &&
        p.x <= f.x + f.width + DROP_MARGIN &&
        p.y >= f.y - DROP_MARGIN &&
        p.y <= f.y + f.height + DROP_MARGIN;
      const area = f.width * f.height;
      if (inside && area < bestArea) {
        best = f.id;
        bestArea = area;
      }
    }
    dropTarget.current = best;
    setDragPreview({ ids, target: best });
  };

  const onNodeDragStop: OnNodeDrag<LenzNode> = (_e, _node, dragged) => {
    if (dragged.some(isSquad)) return;
    commitDrop(
      dragged.filter(isContent).map((n) => n.id),
      dropTarget.current,
    );
    dropTarget.current = null;
  };

  return (
    <div
      ref={containerRef}
      className={`lenz-canvas relative h-full ${connecting ? "is-connecting" : ""}`}
    >
      <ReactFlow<LenzNode, (typeof edges)[number]>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={(c) => connect(c.source, c.target)}
        onConnectStart={() => setConnecting(true)}
        onConnectEnd={onConnectEnd}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onNodeDoubleClick={(e, node) => {
          // Doble clic en la barra de título de un nodo: modo foco.
          const target = e.target as HTMLElement;
          if (!isContent(node) || target.closest("button, input, textarea")) return;
          if (target.closest(".node-drag-handle")) setFocus(node.id);
        }}
        onPaneClick={(e) => {
          if (e.detail !== 2) {
            closeMenu();
            return;
          }
          // Doble clic en el fondo: menú para crear un nodo ahí.
          const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          openMenu({ clientX: e.clientX, clientY: e.clientY, place: { kind: "point", ...p } });
        }}
        onMoveEnd={(_e, vp) => setViewport(vp)}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={viewport ?? undefined}
        fitView={viewport === null}
        // Nunca agrandar por encima de 1: las terminales se ven nítidas solo a escala real.
        fitViewOptions={{ maxZoom: 1, padding: 0.15 }}
        minZoom={0.2}
        maxZoom={1.5}
        snapToGrid
        snapGrid={[SNAP, SNAP]}
        zoomOnDoubleClick={false}
        elevateNodesOnSelect={false}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={["Shift", "Meta", "Control"]}
        deleteKeyCode={["Delete", "Backspace"]}
        connectionLineType={ConnectionLineType.Bezier}
        connectionLineStyle={{ stroke: "var(--color-electric-400)", strokeWidth: 2 }}
        connectionRadius={36}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color="rgba(91,155,255,0.2)"
        />
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap<LenzNode>
          pannable
          zoomable
          position="top-right"
          nodeColor={(n) => (isSquad(n) ? "transparent" : "#1a2f6e")}
          nodeStrokeColor={(n) => (isSquad(n) ? n.data.color : "#5b9bff")}
          maskColor="rgba(5,11,34,0.7)"
        />
        <SelectionToolbar />
      </ReactFlow>

      <CanvasDock onCreate={createInCenter} onGroup={groupSelection} />
      {nodes.length === 0 && (
        <EmptyState title="El lienzo está vacío">
          <div className="flex flex-wrap justify-center gap-2">
            {hasBackend() && (
              <Button onClick={() => createInCenter("terminal")}>Nueva terminal</Button>
            )}
            <Button variant="ghost" onClick={() => createInCenter("task")}>
              Nueva tarea
            </Button>
            <Button variant="ghost" onClick={() => createInCenter("note")}>
              Nueva nota
            </Button>
          </div>
          <p className="m-0 font-mono text-[11px] text-ice/35">
            o doble clic en cualquier parte del lienzo
          </p>
        </EmptyState>
      )}
      <QuickMenu />
      <FocusView />
      <CanvasToast />
    </div>
  );
}
