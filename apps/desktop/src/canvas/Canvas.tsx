import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  MiniMap,
  type MiniMapNodeProps,
  type OnConnectEnd,
  type OnNodeDrag,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { hasMod, isMac } from "@/lib/platform";
import { eventKey, type ShortcutAction } from "@/lib/shortcuts";
import { isShortcut } from "@/lib/use-shortcuts";
import { resolveAppearance } from "@/settings/apply-appearance";
import { doneColumnIds, labColumnIds } from "@/settings/persistence";
import { useCanvasBackgroundStore } from "@/stores/canvas-background-store";
import {
  nodeSize,
  registerChangeAppliers,
  resumeTerminal,
  useCanvasStore,
} from "@/stores/canvas-store";
import { useSettingsStore } from "@/stores/settings-store";
import "./canvas.css";
import { Toast } from "@/components/ui/Toast";
import { CanvasBackdrop } from "./CanvasBackdrop";
import { CanvasDock } from "./CanvasDock";
import { CanvasEmpty } from "./CanvasEmpty";
import { CanvasUsage } from "./CanvasUsage";
import { crispViewport } from "./crisp-viewport";
import { FocusView } from "./FocusView";
import { FlowHighlightContext, flowOf, NO_HIGHLIGHT } from "./flow-highlight";
import { collapsedMembers, SNAP } from "./layout";
import { edgeTypes, nodeTypes } from "./node-types";
import { shownOnCanvas } from "./panels/task-list";
import { QuickMenu } from "./QuickMenu";
import { SelectionToolbar } from "./SelectionToolbar";
import { type ContentKind, isContent, isSquad, type LenzNode } from "./types";

/** Lienzo de flujo: terminales, tareas y notas conectadas, agrupables en squads. */
export function Canvas() {
  // Cada lienzo cargado (uno por proyecto) monta su propia vista, con su viewport guardado.
  const version = useCanvasStore((s) => s.version);
  return (
    <ReactFlowProvider key={version}>
      <FlowCanvas />
    </ReactFlowProvider>
  );
}

/** Marco de un grupo sin los nodos que se arrastran (para saber si el puntero está encima). */
type SquadFrame = { id: string; x: number; y: number; width: number; height: number };

// El store aplica los cambios de React Flow con sus funciones (ver registerChangeAppliers).
registerChangeAppliers({ nodes: applyNodeChanges, edges: applyEdgeChanges });

const DROP_MARGIN = 30;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 1.5;
/** Quietud tras el último movimiento para dar el gesto por terminado y dejar la vista nítida. */
const SETTLE_MS = 200;

/**
 * El pellizco del panel táctil llega en pasos chicos (unos pocos px por evento) y la rueda del
 * mouse en pasos de ~100: el pellizco se multiplica ×10 para que acerque a buen ritmo. En macOS
 * siempre (como React Flow); en Windows se reconoce por el paso chico. Un paso de la rueda sigue
 * igual que antes (sin el ×10 alejaba ×4 de golpe).
 */
const pinchBoost = (e: WheelEvent) =>
  isMac || (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) ? 10 : 1;

/** ¿El evento viene de un campo de texto o de una terminal? Entonces no es un atajo. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select, .xterm") !== null);

const SHORTCUT_KINDS: [ShortcutAction, ContentKind][] = [
  ["newTerminal", "terminal"],
  ["newTask", "task"],
];

function FlowCanvas() {
  const snapEnabled = useSettingsStore((s) => s.settings.canvasSnap);
  const minimap = useSettingsStore((s) => s.settings.minimap);
  const showUsage = useSettingsStore((s) => s.settings.showUsage);
  const backgroundUrl = useCanvasBackgroundStore((s) => s.url);
  const backgroundDim = useSettingsStore((s) => s.settings.canvasDim);
  const backgroundBlur = useSettingsStore((s) => s.settings.canvasBlur);
  const dotsOnTop = useSettingsStore((s) => s.settings.canvasDots);
  const showDots = backgroundUrl === null || dotsOnTop;
  // React Flow pinta controles y selección según el modo; sigue al de Apariencia.
  const colorMode = useSettingsStore((s) => resolveAppearance(s.settings).mode);
  const nodes = useCanvasStore((s) => s.nodes);
  // Las tareas terminadas (en una columna de cierre del tablero) no se ven en el lienzo; siguen
  // en el tablero y en el panel de Tareas. Las de laboratorio y las creadas solo para el tablero
  // tampoco.
  const doneIds = useSettingsStore(useShallow((s) => doneColumnIds(s.settings.boardColumns)));
  const labIds = useSettingsStore(useShallow((s) => labColumnIds(s.settings.boardColumns)));
  // Los nodos de un grupo plegado tampoco: solo se ve el nombre del grupo.
  const shownNodes = useMemo(() => {
    const folded = collapsedMembers(nodes);
    return nodes.map((n) => {
      const hide =
        folded.has(n.id) || (n.type === "task" && !shownOnCanvas(n.data, doneIds, labIds));
      return !!n.hidden === hide ? n : { ...n, hidden: hide };
    });
  }, [nodes, doneIds, labIds]);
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
  const record = useCanvasStore((s) => s.record);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  // Con un solo nodo seleccionado, se ilumina su flujo y se atenúa el resto.
  const selected = useCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.selected && isContent(n)).map((n) => n.id)),
  );
  const highlight = useMemo(
    () => (selected.length === 1 && selected[0] ? flowOf(selected[0], edges) : NO_HIGHLIGHT),
    [selected, edges],
  );
  const {
    screenToFlowPosition,
    getViewport,
    setViewport: moveViewport,
    setCenter,
  } = useReactFlow();
  const revealId = useCanvasStore((s) => s.revealId);
  const containerRef = useRef<HTMLDivElement>(null);

  // Un panel pidió ir a un nodo: se centra con un zoom en que se lea (y la terminal esté en vivo).
  // Con otros nodos que mostrar a la vez (la tarea y la terminal que se le lanzó), se encuadran
  // todos, sin acercar más de 1.
  useEffect(() => {
    if (!revealId) return;
    const { nodes: all, revealAlso } = useCanvasStore.getState();
    useCanvasStore.getState().reveal(null);
    const node = all.find((n) => n.id === revealId);
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 0 : 350;
    const group = [node, ...all.filter((n) => revealAlso.includes(n.id))];
    if (group.length > 1) {
      const boxes = group.map((n) => ({ ...n.position, ...nodeSize(n) }));
      const x = Math.min(...boxes.map((b) => b.x));
      const y = Math.min(...boxes.map((b) => b.y));
      const width = Math.max(...boxes.map((b) => b.x + b.width)) - x;
      const height = Math.max(...boxes.map((b) => b.y + b.height)) - y;
      const box = containerRef.current?.getBoundingClientRect();
      const fit = box ? Math.min(box.width / (width * 1.25), box.height / (height * 1.25)) : 1;
      const zoom = Math.max(0.2, Math.min(1, fit));
      void setCenter(x + width / 2, y + height / 2, { zoom, duration });
      return;
    }
    const { width, height } = nodeSize(node);
    const zoom = Math.min(1, Math.max(getViewport().zoom, 0.9));
    void setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom, duration });
  }, [revealId, getViewport, setCenter]);
  const connectMany = useCanvasStore((s) => s.connectMany);
  const [connecting, setConnecting] = useState(false);
  const frames = useRef<SquadFrame[]>([]);
  /** Zoom al empezar el gesto (ver crispViewport); `null` mientras la vista está quieta. */
  const gestureFromZoom = useRef<number | null>(null);
  /** Ajuste nítido pendiente: corre cuando el gesto lleva un rato quieto. */
  const settleTimer = useRef<number | undefined>(undefined);
  /** Última posición del cursor dentro del lienzo, en píxeles del contenedor. */
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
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
      void createAt(kind, { kind: "point", x: c.x, y: c.y - 100 });
    },
    [center, createAt],
  );

  // Zoom con Ctrl + rueda y con el pellizco del panel táctil (el navegador lo manda como Ctrl +
  // rueda): lo hacemos nosotros en todo el lienzo, también encima de una terminal o un texto
  // (`nowheel`, que React Flow ignora), para que la velocidad sea la misma en todos lados.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !(e.target instanceof Element)) return;
      if (!e.target.closest(".react-flow")) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const { x, y, zoom } = getViewport();
      const factor = 2 ** (-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002) * pinchBoost(e));
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
      // El punto bajo los dedos se queda quieto.
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const k = next / zoom;
      moveViewport({ x: px - (px - x) * k, y: py - (py - y) * k, zoom: next });
    };
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, [getViewport, moveViewport]);

  // Dónde está el cursor: ahí se ancla el ajuste nítido, para que el punto que se mira no salte.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const track = (e: PointerEvent | WheelEvent) => {
      const rect = el.getBoundingClientRect();
      lastPointer.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const forget = () => {
      lastPointer.current = null;
    };
    el.addEventListener("pointermove", track, { passive: true });
    el.addEventListener("wheel", track, { capture: true, passive: true });
    el.addEventListener("pointerleave", forget);
    return () => {
      el.removeEventListener("pointermove", track);
      el.removeEventListener("wheel", track, { capture: true });
      el.removeEventListener("pointerleave", forget);
      window.clearTimeout(settleTimer.current);
    };
  }, []);

  /**
   * Deja la vista nítida cuando el gesto terminó de verdad. React Flow avisa `onMoveEnd` entre
   * tandas de la rueda o del trackpad (y en cada paso de nuestro zoom sobre terminales): ajustar
   * ahí hacía saltar la vista al 100 % en medio del gesto.
   */
  const settleViewport = useCallback(() => {
    const vp = getViewport();
    const fromZoom = gestureFromZoom.current ?? vp.zoom;
    gestureFromZoom.current = null;
    const rect = containerRef.current?.getBoundingClientRect();
    const anchor =
      lastPointer.current ?? (rect ? { x: rect.width / 2, y: rect.height / 2 } : { x: 0, y: 0 });
    const crisp = crispViewport(vp, anchor, window.devicePixelRatio || 1, fromZoom);
    if (crisp.x !== vp.x || crisp.y !== vp.y || crisp.zoom !== vp.zoom) {
      void moveViewport(crisp);
    }
    setViewport(crisp);
  }, [getViewport, moveViewport, setViewport]);

  // Atajos de una tecla (sin modificadores) mientras no se escribe en ningún lado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      // Las combinaciones se eligen en Ajustes > Atajos. En un campo de texto, Mod+Z deshace el texto.
      const kind = SHORTCUT_KINDS.find(([action]) => isShortcut(e, action))?.[1];
      if (kind) {
        e.preventDefault();
        createInCenter(kind);
      } else if (isShortcut(e, "group")) {
        e.preventDefault();
        groupSelection();
      } else if (isShortcut(e, "undo")) {
        e.preventDefault();
        undo();
      } else if (isShortcut(e, "redo") || (hasMod(e) && !e.shiftKey && eventKey(e) === "y")) {
        // Mod+Y rehace también, como en Windows.
        e.preventDefault();
        redo();
      } else if (e.key === "Enter" && !e.shiftKey && !e.altKey && !hasMod(e)) {
        // Enter reanuda la terminal seleccionada si es una conversación que ya no corre (lo
        // anuncia su tarjeta), igual que en la vista Terminal.
        const picked = useCanvasStore.getState().nodes.filter((n) => n.selected);
        const [only] = picked;
        if (picked.length !== 1 || only?.type !== "terminal") return;
        if (!only.data.exited || !only.data.conversation) return;
        e.preventDefault();
        void resumeTerminal(only.data.sessionId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createInCenter, groupSelection, undo, redo]);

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

  const onNodeDragStart: OnNodeDrag<LenzNode> = () => {
    // Mover nodos se puede deshacer: se guarda cómo estaban antes de arrastrar.
    record();
    const all = useCanvasStore.getState().nodes;
    // Dónde se puede soltar: el marco de cada grupo tal como está al empezar a arrastrar.
    // Los plegados no: lo que entrara ahí desaparecería de la vista.
    frames.current = all
      .filter(isSquad)
      .filter((squad) => !squad.data.collapsed)
      .map((squad) => {
        const { width, height } = nodeSize(squad);
        return { id: squad.id, ...squad.position, width, height };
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
      frames.current,
    );
    dropTarget.current = null;
  };

  return (
    <div
      ref={containerRef}
      className={`lenz-canvas relative h-full ${connecting ? "is-connecting" : ""} ${highlight.active ? "is-highlighting" : ""}`}
    >
      {backgroundUrl && (
        <CanvasBackdrop url={backgroundUrl} dim={backgroundDim} blur={backgroundBlur} />
      )}
      <FlowHighlightContext.Provider value={highlight}>
        <ReactFlow<LenzNode, (typeof edges)[number]>
          nodes={shownNodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={(c) => {
            // Si el origen (o el destino) es parte de una selección de varios, se conectan todos.
            const ids = new Set(selected);
            if (ids.size > 1 && ids.has(c.source) && !ids.has(c.target)) {
              connectMany([...ids].map((id): [string, string] => [id, c.target]));
            } else if (ids.size > 1 && ids.has(c.target) && !ids.has(c.source)) {
              connectMany([...ids].map((id): [string, string] => [c.source, id]));
            } else {
              connect(c.source, c.target);
            }
          }}
          onConnectStart={() => setConnecting(true)}
          onConnectEnd={onConnectEnd}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onNodeDoubleClick={(e, node) => {
            // Doble clic en la barra de título de un nodo: modo foco.
            const target = e.target as HTMLElement;
            if (!isContent(node) || target.closest("button, input, textarea")) return;
            // Una dormida no tiene proceso que mostrar en grande: se reanuda desde su tarjeta.
            if (node.type === "terminal" && node.data.dormant) return;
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
          onMoveStart={(_e, vp) => {
            // Una tanda nueva del mismo gesto: se cancela el ajuste y se conserva el zoom inicial.
            window.clearTimeout(settleTimer.current);
            gestureFromZoom.current ??= vp.zoom;
          }}
          onMoveEnd={() => {
            window.clearTimeout(settleTimer.current);
            settleTimer.current = window.setTimeout(settleViewport, SETTLE_MS);
          }}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultViewport={viewport ?? undefined}
          fitView={viewport === null}
          // Nunca agrandar por encima de 1: las terminales se ven nítidas solo a escala real.
          fitViewOptions={{ maxZoom: 1, padding: 0.15 }}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          snapToGrid={snapEnabled}
          snapGrid={[SNAP, SNAP]}
          zoomOnDoubleClick={false}
          // Panel táctil: dos dedos mueven el lienzo y pellizcar hace zoom (como Figma o n8n).
          // Con mouse: la rueda mueve y Ctrl + rueda hace zoom.
          panOnScroll
          // Sin `onlyRenderVisibleElements`, a propósito: medido con 60 nodos, montar y medir
          // cada nodo que entra a la vista durante el paneo costaba más que dibujarlos todos
          // (cuadros de hasta 500 ms contra ninguno). Lo caro de las terminales fuera de la
          // vista (xterm y WebGL) ya lo ahorra el pool: ver TerminalNode.
          zoomOnPinch
          elevateNodesOnSelect={false}
          selectionKeyCode="Shift"
          multiSelectionKeyCode={["Shift", "Meta", "Control"]}
          deleteKeyCode={["Delete", "Backspace"]}
          connectionLineType={ConnectionLineType.Bezier}
          connectionLineStyle={{ stroke: "var(--color-electric-400)", strokeWidth: 2 }}
          connectionRadius={36}
          colorMode={colorMode}
          proOptions={{ hideAttribution: true }}
        >
          {showDots && (
            <Background
              variant={BackgroundVariant.Dots}
              gap={24}
              // Sobre el azul oscuro, puntos de 1 px al 20 % casi no se veían.
              size={1.6}
              color="color-mix(in srgb, var(--color-electric-400) 50%, transparent)"
            />
          )}
          <Controls showInteractive={false} position="bottom-right" />
          {minimap && (
            <MiniMap<LenzNode>
              pannable
              zoomable
              position="top-right"
              nodeColor={(n) =>
                isSquad(n)
                  ? n.data.collapsed
                    ? n.data.color
                    : "transparent"
                  : "color-mix(in srgb, var(--color-electric-400) 30%, var(--color-navy-800))"
              }
              nodeComponent={MiniMapNode}
              nodeStrokeColor={(n) => (isSquad(n) ? n.data.color : "var(--color-electric-400)")}
              // Fuera de la vista se oscurece hacia el fondo hondo; la vista queda clara y con borde.
              maskColor="color-mix(in srgb, var(--color-navy-975) 75%, transparent)"
              maskStrokeColor="color-mix(in srgb, var(--color-electric-400) 70%, transparent)"
              maskStrokeWidth={2}
            />
          )}
          <SelectionToolbar />
        </ReactFlow>
      </FlowHighlightContext.Provider>

      {showUsage && <CanvasUsage />}
      <CanvasDock onCreate={createInCenter} onGroup={groupSelection} />
      {nodes.length === 0 && (
        <CanvasEmpty
          onMenu={(clientX, clientY) => {
            const p = screenToFlowPosition({ x: clientX, y: clientY });
            openMenu({ clientX, clientY, place: { kind: "point", ...p } });
          }}
        />
      )}
      <QuickMenu />
      <FocusView />
      <Toast />
    </div>
  );
}

/**
 * Nodo del minimapa. Un grupo plegado es solo una barra y ahí casi no se vería: se dibuja con el
 * tamaño que tiene abierto, relleno de su color, para ubicarlo de un vistazo.
 */
function MiniMapNode({
  id,
  x,
  y,
  width,
  height,
  borderRadius,
  className,
  color,
  shapeRendering,
  strokeColor,
  strokeWidth,
  style,
}: MiniMapNodeProps) {
  const folded = useCanvasStore((s) => {
    const node = s.nodes.find((n) => n.id === id);
    return node && isSquad(node) ? node.data.collapsed : undefined;
  });
  const box = folded ?? { width, height };
  return (
    <rect
      className={className}
      x={x}
      y={y}
      rx={borderRadius}
      ry={borderRadius}
      width={box.width}
      height={box.height}
      style={{
        ...style,
        fill: color,
        fillOpacity: folded ? 0.45 : undefined,
        stroke: strokeColor,
        strokeWidth: folded ? (strokeWidth ?? 2) * 2 : strokeWidth,
      }}
      shapeRendering={shapeRendering}
    />
  );
}
