import { useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon, FitIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useNotesStore } from "@/stores/notes-store";
import { buildGraph, type Graph } from "./graph-model";
import { GraphSim } from "./graph-sim";

/** Colores por carpeta de primer nivel (tokens del tema: siguen al modo claro y al acento). */
const GROUP_COLORS = [
  "--color-electric-400",
  "--syn-green",
  "--syn-amber",
  "--syn-pink",
  "--syn-violet",
  "--syn-cyan",
  "--syn-orange",
];

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
/** Con menos zoom que esto, solo se ven los nombres de las notas importantes o resaltadas. */
const LABEL_ZOOM = 0.9;

const radiusOf = (degree: number) => 3.5 + Math.sqrt(degree) * 2.2;

type Theme = {
  groups: string[];
  text: string;
  muted: string;
  line: string;
  accent: string;
  bg: string;
  font: string;
};

function readTheme(el: HTMLElement): Theme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    groups: GROUP_COLORS.map((name) => v(name, "#5b9bff")),
    text: v("--color-ice", "#f1f2f4"),
    muted: v("--syn-muted", "#8a93a6"),
    line: v("--color-navy-800", "#2a3142"),
    accent: v("--color-electric-400", "#5b9bff"),
    bg: v("--color-navy-950", "#0b0f18"),
    font: v("--font-sans", "sans-serif"),
  };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * El grafo de la bóveda (fase 3), en un `<canvas>`: liviano aunque haya cientos de notas.
 * Se anima solo mientras se acomoda; después queda quieto y solo se redibuja al moverlo.
 * Arrastrar el fondo lo mueve, la rueda acerca, arrastrar un nodo lo acomoda y clic abre la nota.
 * Pasar el mouse resalta la nota y sus vecinas.
 */
export function NoteGraph({ onClose }: { onClose: () => void }) {
  const t = useT().notes;
  const links = useNotesStore((s) => s.links);
  const resolver = useNotesStore((s) => s.resolver);
  const active = useNotesStore((s) => s.active);
  const [local, setLocal] = useState(false);
  const [depth, setDepth] = useState(1);
  const [orphans, setOrphans] = useState(true);
  const [ghosts, setGhosts] = useState(false);
  const focus = local ? active : null;

  const graph = useMemo<Graph>(
    () => buildGraph(links, resolver, { focus, depth, orphans, ghosts }),
    [links, resolver, focus, depth, orphans, ghosts],
  );

  // Carpetas de primer nivel por cantidad de notas: las primeras llevan los colores.
  const groups = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of graph.nodes) if (!n.ghost) count.set(n.group, (count.get(n.group) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  }, [graph]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  /** Posiciones de la vez anterior (al filtrar, las notas que siguen no saltan). */
  const positions = useRef(new Map<string, [number, number]>());
  const [hovered, setHovered] = useState<string | null>(null);
  const fitRef = useRef<() => void>(() => {});
  /** La nota abierta se lee al dibujar: cambiarla no rehace la simulación. */
  const activeRef = useRef(active);
  const redrawRef = useRef<() => void>(() => {});
  useEffect(() => {
    activeRef.current = active;
    redrawRef.current();
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const theme = readTheme(wrap);
    const { nodes, edges } = graph;
    const n = nodes.length;
    const sim = new GraphSim(n, edges);
    sim.adopt(
      nodes.map((node) => node.id),
      positions.current,
    );
    const still = reducedMotion();
    if (still) sim.settle();

    const neighbors: number[][] = nodes.map(() => []);
    for (const [a, b] of edges) {
      neighbors[a]?.push(b);
      neighbors[b]?.push(a);
    }
    const colorOf = (i: number) => {
      const node = nodes[i];
      if (!node || node.ghost) return theme.muted;
      const g = groups.indexOf(node.group);
      return g >= 0 && g < theme.groups.length ? (theme.groups[g] ?? theme.accent) : theme.muted;
    };

    // Vista: desplazamiento y zoom (en píxeles CSS).
    let width = 0;
    let height = 0;
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let fitted = false;
    let hover = -1;
    let frame = 0;
    let dirty = true;
    /** El usuario ya lo movió o le hizo zoom: deja de encuadrarse solo. */
    let userMoved = false;

    const fitView = () => {
      const [minX, minY, maxX, maxY] = sim.bounds();
      const w = Math.max(maxX - minX, 1);
      const h = Math.max(maxY - minY, 1);
      zoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Math.min(width / (w + 120), height / (h + 120))),
      );
      zoom = Math.min(zoom, 1.6);
      panX = width / 2 - ((minX + maxX) / 2) * zoom;
      panY = height / 2 - ((minY + maxY) / 2) * zoom;
      dirty = true;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!fitted) {
        fitView();
        fitted = true;
      }
      dirty = true;
      schedule();
    };

    const draw = () => {
      const activeIndex = nodes.findIndex((node) => node.id === activeRef.current);
      ctx.clearRect(0, 0, width, height);
      const lit = new Set<number>();
      if (hover >= 0) {
        lit.add(hover);
        for (const j of neighbors[hover] ?? []) lit.add(j);
      }
      const dim = hover >= 0;
      ctx.save();
      ctx.translate(panX, panY);
      ctx.scale(zoom, zoom);

      // Aristas: todas juntas en un solo trazo; las de la nota resaltada, aparte y con color.
      ctx.lineWidth = 1 / zoom;
      ctx.strokeStyle = theme.text;
      ctx.globalAlpha = dim ? 0.06 : 0.16;
      ctx.beginPath();
      for (const [a, b] of edges) {
        if (dim && (a === hover || b === hover)) continue;
        ctx.moveTo(sim.x[a] ?? 0, sim.y[a] ?? 0);
        ctx.lineTo(sim.x[b] ?? 0, sim.y[b] ?? 0);
      }
      ctx.stroke();
      if (dim) {
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = colorOf(hover);
        ctx.lineWidth = 1.6 / zoom;
        ctx.beginPath();
        for (const j of neighbors[hover] ?? []) {
          ctx.moveTo(sim.x[hover] ?? 0, sim.y[hover] ?? 0);
          ctx.lineTo(sim.x[j] ?? 0, sim.y[j] ?? 0);
        }
        ctx.stroke();
      }

      // Nodos.
      for (let i = 0; i < n; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        const r = radiusOf(node.degree);
        ctx.globalAlpha = dim && !lit.has(i) ? 0.18 : node.ghost ? 0.55 : 1;
        ctx.beginPath();
        ctx.arc(sim.x[i] ?? 0, sim.y[i] ?? 0, r, 0, Math.PI * 2);
        if (node.ghost) {
          ctx.lineWidth = 1.2 / zoom;
          ctx.strokeStyle = colorOf(i);
          ctx.stroke();
        } else {
          ctx.fillStyle = colorOf(i);
          ctx.fill();
        }
        // La nota abierta lleva un anillo.
        if (i === activeIndex) {
          ctx.globalAlpha = 1;
          ctx.lineWidth = 2 / zoom;
          ctx.strokeStyle = theme.text;
          ctx.beginPath();
          ctx.arc(sim.x[i] ?? 0, sim.y[i] ?? 0, r + 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Nombres: con zoom suficiente, o los resaltados, la abierta y las más enlazadas.
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const size = 11.5 / Math.max(zoom, 0.6);
      ctx.font = `500 ${size}px ${theme.font}`;
      for (let i = 0; i < n; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        const show =
          zoom >= LABEL_ZOOM ||
          lit.has(i) ||
          i === activeIndex ||
          (node.degree >= 5 && zoom > 0.45);
        if (!show) continue;
        ctx.globalAlpha = dim && !lit.has(i) ? 0.15 : lit.has(i) || i === activeIndex ? 1 : 0.75;
        ctx.fillStyle = i === hover ? theme.text : theme.muted;
        if (lit.has(i) || i === activeIndex) ctx.fillStyle = theme.text;
        ctx.fillText(node.label, sim.x[i] ?? 0, (sim.y[i] ?? 0) + radiusOf(node.degree) + 4 / zoom);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const loop = () => {
      frame = 0;
      if (sim.running && !still) {
        // Unos pasos por cuadro: se acomoda rápido sin trabar la ventana.
        for (let k = 0; k < 2 && sim.running; k += 1) sim.tick();
        // Mientras crece, se sigue encuadrando (hasta que el usuario lo mueva).
        if (!userMoved) fitView();
        dirty = true;
      }
      if (dirty) {
        draw();
        dirty = false;
      }
      if (sim.running && !still) schedule();
      else
        for (let i = 0; i < n; i += 1)
          positions.current.set(nodes[i]?.id ?? "", [sim.x[i] ?? 0, sim.y[i] ?? 0]);
    };
    function schedule() {
      if (!frame) frame = requestAnimationFrame(loop);
    }
    const redraw = () => {
      dirty = true;
      schedule();
    };

    // Puntero → coordenadas del grafo, y el nodo que hay debajo.
    const toWorld = (cx: number, cy: number) => {
      const rect = canvas.getBoundingClientRect();
      return [(cx - rect.left - panX) / zoom, (cy - rect.top - panY) / zoom] as const;
    };
    const nodeAt = (cx: number, cy: number) => {
      const [wx, wy] = toWorld(cx, cy);
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < n; i += 1) {
        const r = radiusOf(nodes[i]?.degree ?? 0) + 4 / zoom;
        const d = Math.hypot((sim.x[i] ?? 0) - wx, (sim.y[i] ?? 0) - wy);
        if (d <= r && d < bestD) {
          best = i;
          bestD = d;
        }
      }
      return best;
    };

    let drag: { kind: "pan" | "node"; index: number; x: number; y: number; moved: boolean } | null =
      null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const index = nodeAt(e.clientX, e.clientY);
      drag = { kind: index >= 0 ? "node" : "pan", index, x: e.clientX, y: e.clientY, moved: false };
      if (index >= 0) sim.fixed[index] = 1;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag) {
        const index = nodeAt(e.clientX, e.clientY);
        if (index !== hover) {
          hover = index;
          canvas.style.cursor = index >= 0 ? "pointer" : "grab";
          setHovered(index >= 0 ? (nodes[index]?.id ?? null) : null);
          redraw();
        }
        return;
      }
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      if (drag.kind === "pan") {
        userMoved = true;
        panX += dx;
        panY += dy;
        drag.x = e.clientX;
        drag.y = e.clientY;
        canvas.style.cursor = "grabbing";
      } else {
        const [wx, wy] = toWorld(e.clientX, e.clientY);
        sim.x[drag.index] = wx;
        sim.y[drag.index] = wy;
        if (!still) sim.reheat(0.3);
      }
      redraw();
    };
    const onPointerUp = () => {
      if (!drag) return;
      const { kind, index, moved } = drag;
      drag = null;
      canvas.style.cursor = hover >= 0 ? "pointer" : "grab";
      if (kind === "node") {
        sim.fixed[index] = 0;
        if (!moved) {
          const node = nodes[index];
          if (!node) return;
          const store = useNotesStore.getState();
          if (node.ghost) void store.openOrCreate(node.label);
          else void store.openNote(node.id);
          onClose();
        }
      }
      redraw();
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * Math.exp(-e.deltaY * 0.0015)));
      panX = mx - ((mx - panX) / zoom) * next;
      panY = my - ((my - panY) / zoom) * next;
      zoom = next;
      userMoved = true;
      redraw();
    };
    const onLeave = () => {
      if (hover < 0 || drag) return;
      hover = -1;
      setHovered(null);
      redraw();
    };
    const onDoubleClick = (e: MouseEvent) => {
      if (nodeAt(e.clientX, e.clientY) < 0) fitView();
      redraw();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);
    canvas.style.cursor = "grab";
    fitRef.current = () => {
      fitView();
      redraw();
    };
    redrawRef.current = redraw;
    resize();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
      for (let i = 0; i < n; i += 1)
        positions.current.set(nodes[i]?.id ?? "", [sim.x[i] ?? 0, sim.y[i] ?? 0]);
    };
  }, [graph, groups, onClose]);

  // Esc vuelve a la nota.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const hoveredNode = hovered ? graph.nodes.find((node) => node.id === hovered) : null;
  const edgesCount = graph.edges.length;

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-navy-950">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t.graph.summary(graph.nodes.length, edgesCount)}
        className="absolute inset-0 h-full w-full touch-none"
      />

      {/* Controles arriba a la izquierda. */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-navy-800 bg-navy-975/90 p-1 text-caption text-ice/70 backdrop-blur-sm">
        <fieldset className="m-0 flex items-center gap-px rounded-md border-0 p-0">
          <legend className="sr-only">{t.graph.scope}</legend>
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={local === on}
              disabled={on && !active}
              onClick={() => setLocal(on)}
              className={`cursor-pointer rounded border-0 px-2 py-1 disabled:cursor-default disabled:opacity-40 ${
                local === on ? "bg-navy-800 text-ice" : "bg-transparent text-inherit hover:text-ice"
              }`}
            >
              {on ? t.graph.local : t.graph.global}
            </button>
          ))}
        </fieldset>
        {local ? (
          <label className="flex items-center gap-1.5 px-1.5">
            {t.graph.depth}
            <input
              type="range"
              min={1}
              max={3}
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              className="w-16 accent-[var(--color-electric-400)]"
            />
            <span className="w-3 text-ice tabular-nums">{depth}</span>
          </label>
        ) : (
          <Check label={t.graph.orphans} checked={orphans} onChange={setOrphans} />
        )}
        <Check label={t.graph.ghosts} checked={ghosts} onChange={setGhosts} />
      </div>

      <div className="absolute top-3 right-3 flex items-center gap-1">
        <IconButton label={t.graph.fit} onClick={() => fitRef.current()}>
          <FitIcon className="size-3.5" />
        </IconButton>
        <IconButton label={t.graph.close} onClick={onClose}>
          <CloseIcon className="size-3.5" />
        </IconButton>
      </div>

      {/* Leyenda de colores por carpeta, y qué nota hay bajo el puntero. */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[60%] flex-wrap gap-x-3 gap-y-1 text-caption text-ice/60">
        {groups.slice(0, GROUP_COLORS.length).map((g, i) => (
          <span key={g || "/"} className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ background: `var(${GROUP_COLORS[i]})` }}
            />
            {g || t.graph.rootGroup}
          </span>
        ))}
      </div>
      <div className="pointer-events-none absolute right-3 bottom-3 text-right text-caption text-ice/50">
        {hoveredNode ? (
          <span className="text-ice">
            {hoveredNode.ghost ? t.graph.ghost(hoveredNode.label) : hoveredNode.id}
            {" · "}
            {t.graph.links(hoveredNode.degree)}
          </span>
        ) : (
          t.graph.summary(graph.nodes.length, edgesCount)
        )}
      </div>

      {graph.nodes.length === 0 && (
        <p className="absolute inset-0 m-0 flex items-center justify-center text-body text-ice/50">
          {t.graph.empty}
        </p>
      )}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:text-ice">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-[var(--color-electric-400)]"
      />
      {label}
    </label>
  );
}
