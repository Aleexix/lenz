import { useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { FitIcon, OptionsIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import { GROUP_COLORS } from "./graph-colors";
import { buildGraph, type Graph } from "./graph-model";
import { GraphSim } from "./graph-sim";
import { gridOf, zoneAt, zoneCenter, zoneLabel, zoneLines, zoneOfTag } from "./graph-zones";

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
/**
 * Nombres: en reposo no se ve ninguno (como en Obsidian). Aparecen al señalar una nota (ella y
 * sus vecinas) o al acercar mucho: desde `LABEL_ZOOM` se van encendiendo hasta `LABEL_ZOOM_FULL`.
 */
const LABEL_ZOOM = 1.6;
const LABEL_ZOOM_FULL = 2.2;

const radiusOf = (degree: number) => 3.5 + Math.sqrt(degree) * 2.2;

/** Entrada al abrir: cada nota aparece en `ENTER_MS`, una tras otra desde el centro. */
const ENTER_MS = 360;
const ENTER_STEP = 6;
const ENTER_STAGGER = 240;
const ENTER_TOTAL = ENTER_MS + ENTER_STAGGER;
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const progress = (elapsed: number) => easeOut(Math.min(1, Math.max(0, elapsed / ENTER_MS)));

type Theme = {
  groups: string[];
  text: string;
  muted: string;
  line: string;
  accent: string;
  bg: string;
  /** Gris sólido de los puntos: el texto mezclado con el fondo (sigue al modo claro). */
  node: string;
  font: string;
  /** Modo claro: los enlaces llevan más tinta para que se vean igual que en el oscuro. */
  light: boolean;
};

/** Mezcla dos colores `#rgb`/`#rrggbb` (`t` = cuánto de `a`); si no se pueden leer, devuelve `a`. */
function mixHex(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.replace("#", "");
    const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
    if (!/^[0-9a-f]{6}$/i.test(full)) return null;
    return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
  };
  const ca = parse(a);
  const cb = parse(b);
  if (!ca || !cb) return a;
  const mixed = ca.map((v, i) => Math.round(v * t + (cb[i] ?? 0) * (1 - t)));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function readTheme(el: HTMLElement): Theme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const text = v("--color-ice", "#f1f2f4");
  const bg = v("--color-navy-950", "#0b0f18");
  return {
    node: mixHex(text, bg, 0.62),
    groups: GROUP_COLORS.map((name) => v(name, "#5b9bff")),
    text: v("--color-ice", "#f1f2f4"),
    muted: v("--syn-muted", "#8a93a6"),
    line: v("--color-navy-800", "#2a3142"),
    accent: v("--color-electric-400", "#5b9bff"),
    bg: v("--color-navy-950", "#0b0f18"),
    font: v("--font-sans", "sans-serif"),
    light: document.documentElement.dataset.theme === "light",
  };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Dónde quedó cada nota la última vez que se dibujó el grafo. Vive fuera del componente: al
 * volver a la pestaña del grafo (o filtrar) las notas no saltan ni se repite la entrada.
 */
const savedPositions = new Map<string, [number, number]>();

/**
 * El grafo de la bóveda (fase 3), en un `<canvas>`: liviano aunque haya cientos de notas.
 * Se anima solo mientras se acomoda; después queda quieto y solo se redibuja al moverlo.
 * Arrastrar el fondo lo mueve, la rueda acerca, arrastrar un nodo lo acomoda y clic abre la nota.
 * Estilo "tinta": puntos sólidos y líneas finas. Cada nota lleva el color de su categoría
 * (`categoria:` en su frontmatter; gris si no tiene). Pasar el mouse marca un poco más sus enlaces
 * y apaga las notas que no son vecinas. Las notas sin crear se ven vacías y punteadas.
 * Al abrirlo, las notas aparecen una tras otra (salvo con movimiento reducido). La ruedita del
 * mouse lo mueve aunque haya una nota debajo. Con los cuadrantes prendidos, el grafo se divide en
 * cuatro zonas con nombre y color. Cada nota que se arrastra queda donde se soltó y lleva su zona
 * en el frontmatter (`zona: Ideas`), así se sabe de qué zona es aunque se cierre la app; clic
 * derecho la suelta y le quita la etiqueta.
 */
export function NoteGraph({ onLeave }: { onLeave: () => void }) {
  const t = useT().notes;
  const links = useNotesStore((s) => s.links);
  const resolver = useNotesStore((s) => s.resolver);
  const categories = useNotesStore((s) => s.categories);
  const active = useNotesStore((s) => s.active);
  const vault = useNotesStore((s) => s.vault);
  const layout = useSettingsStore((s) => s.settings.notesGraph);
  const updateSettings = useSettingsStore((s) => s.update);
  const pinCount = layout.vault === vault ? Object.keys(layout.pins).length : 0;
  const [local, setLocal] = useState(false);
  const [depth, setDepth] = useState(1);
  const [orphans, setOrphans] = useState(true);
  const [ghosts, setGhosts] = useState(false);
  const focus = local ? active : null;

  // Categorías de toda la bóveda, por cantidad de notas: las primeras llevan los colores (así un
  // filtro no cambia el color de nada). Sin distinguir mayúsculas; se muestra la primera forma.
  const groups = useMemo(() => {
    const count = new Map<string, { label: string; n: number }>();
    for (const raw of Object.values(categories)) {
      const label = raw.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const known = count.get(key);
      if (known) known.n += 1;
      else count.set(key, { label, n: 1 });
    }
    return [...count.values()].sort((a, b) => b.n - a.n).map((c) => c.label);
  }, [categories]);

  // Ver una zona o una categoría (o las dos): esas notas y las que se enlazan con ellas.
  const [zoneFilter, setZoneFilter] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const zoneTags = useNotesStore((s) => s.zones);
  const zoneOn = zoneFilter !== null && layout.zones && zoneFilter < layout.count;
  const category = categoryFilter && groups.includes(categoryFilter) ? categoryFilter : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: los nombres cambian la zona de cada etiqueta.
  const filterMembers = useMemo(() => {
    if (!zoneOn && !category) return null;
    const wanted = category?.toLowerCase();
    return resolver.notes.filter(
      (path) =>
        (!zoneOn || zoneOfTag(zoneTags[path]) === zoneFilter) &&
        (!wanted || categories[path]?.trim().toLowerCase() === wanted),
    );
  }, [zoneOn, zoneFilter, category, zoneTags, categories, resolver, layout.names]);

  const graph = useMemo<Graph>(
    () =>
      buildGraph(links, resolver, {
        focus: filterMembers ? null : focus,
        depth,
        orphans,
        ghosts,
        categories,
        only: filterMembers,
      }),
    [links, resolver, focus, depth, orphans, ghosts, categories, filterMembers],
  );

  const shownGroups = useMemo(
    () => new Set(graph.nodes.map((n) => n.group.toLowerCase())),
    [graph],
  );
  const uncategorized = useMemo(() => graph.nodes.some((n) => !n.ghost && !n.group), [graph]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  /** Vuelve a leer las notas soltadas (al prender o apagar los cuadrantes, o soltarlas todas). */
  const applyPinsRef = useRef<() => void>(() => {});
  const [hovered, setHovered] = useState<string | null>(null);
  const fitRef = useRef<() => void>(() => {});
  /** La nota abierta se lee al dibujar: cambiarla no rehace la simulación. */
  const activeRef = useRef(active);
  const redrawRef = useRef<() => void>(() => {});
  useEffect(() => {
    activeRef.current = active;
    redrawRef.current();
  }, [active]);

  const appearance = useSettingsStore(
    (s) => `${s.settings.theme}|${s.settings.mode}|${s.settings.accent}`,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `appearance` solo hace releer los colores del tema.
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
      savedPositions,
    );
    const still = reducedMotion();
    if (still) sim.settle();
    // Solo la primera vez que se abre (al filtrar, las notas que siguen ya tienen lugar).
    const enterAt = !still && savedPositions.size === 0 ? performance.now() : 0;
    const entering = () => enterAt > 0 && performance.now() - enterAt < ENTER_TOTAL;

    const neighbors: number[][] = nodes.map(() => []);
    for (const [a, b] of edges) {
      neighbors[a]?.push(b);
      neighbors[b]?.push(a);
    }
    /** Color de la categoría; gris sólido si no tiene (o si hay más categorías que colores). */
    const colorOf = (i: number) => {
      const node = nodes[i];
      if (!node || node.ghost || !node.group) return theme.node;
      const g = groups.findIndex((name) => name.toLowerCase() === node.group.toLowerCase());
      return g >= 0 && g < theme.groups.length ? (theme.groups[g] ?? theme.node) : theme.node;
    };

    // Cuadrantes: las notas que se soltaron en uno quedan fijas ahí (los enlaces siguen igual).
    let zonesOn = false;
    const pinsNow = () => {
      const graph = useSettingsStore.getState().settings.notesGraph;
      const current = useNotesStore.getState().vault;
      return graph.zones && graph.vault === current ? graph.pins : null;
    };
    const applyPins = () => {
      const pins = pinsNow();
      zonesOn = useSettingsStore.getState().settings.notesGraph.zones;
      // Las que tienen `zona:` pero no un lugar guardado (p. ej. etiquetadas a mano o en otro
      // equipo) se acomodan en su cuadrante, en filas desde la cruz.
      const tags = useNotesStore.getState().zones;
      const count = useSettingsStore.getState().settings.notesGraph.count;
      const placed: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const node = nodes[i];
        let at = pins && node && !node.ghost ? pins[node.id] : undefined;
        if (!at && pins && node && !node.ghost) {
          const q = zoneOfTag(tags[node.id]);
          if (q >= 0) {
            // En filas de 4 alrededor del centro de su zona.
            const k = placed[q] ?? 0;
            placed[q] = k + 1;
            const [zx, zy] = zoneCenter(count, q);
            at = [zx + ((k % 4) - 1.5) * 48, zy + (Math.floor(k / 4) - 1) * 48];
          }
        }
        if (at) {
          sim.x[i] = at[0];
          sim.y[i] = at[1];
        }
        sim.fixed[i] = at ? 1 : 0;
      }
    };
    applyPins();
    const savePin = (id: string, at: [number, number] | null) => {
      const { settings, update } = useSettingsStore.getState();
      const graph = settings.notesGraph;
      const current = useNotesStore.getState().vault;
      const pins = { ...(graph.vault === current ? graph.pins : {}) };
      if (at) pins[id] = at;
      else delete pins[id];
      update({ notesGraph: { ...graph, vault: current, pins } });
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
      if (!fitted && width > 0) {
        const graphLayout = useSettingsStore.getState().settings.notesGraph;
        const view = graphLayout.vault === useNotesStore.getState().vault ? graphLayout.view : null;
        if (view) {
          zoom = view.zoom;
          panX = width / 2 - view.x * zoom;
          panY = height / 2 - view.y * zoom;
          userMoved = true;
        } else fitView();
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
      const elapsed = enterAt > 0 ? performance.now() - enterAt : Infinity;
      /** Cuánto apareció cada nota (1 = del todo). */
      const appear = (i: number) =>
        enterAt > 0 ? progress(elapsed - Math.min(i * ENTER_STEP, ENTER_STAGGER)) : 1;
      const edgesIn = enterAt > 0 ? easeOut(Math.min(1, elapsed / ENTER_TOTAL)) : 1;
      if (zonesOn) {
        // La cuadrícula de zonas está en el grafo: se mueve y acerca con él. Las celdas de los
        // bordes siguen hasta el borde de la vista.
        const zonesLayout = useSettingsStore.getState().settings.notesGraph;
        const count = zonesLayout.count;
        const [cols, rows] = gridOf(count);
        const { xs, ys } = zoneLines(count);
        const vx = xs.map((x) => Math.round(panX + x * zoom) + 0.5);
        const vy = ys.map((y) => Math.round(panY + y * zoom) + 0.5);
        const colEdges = [0, ...vx, width];
        const rowEdges = [0, ...vy, height];
        ctx.font = `600 10.5px ${theme.font}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const i = row * cols + col;
            const x0 = Math.max(0, colEdges[col] ?? 0);
            const x1 = Math.min(width, colEdges[col + 1] ?? width);
            const y0 = Math.max(0, rowEdges[row] ?? 0);
            const y1 = Math.min(height, rowEdges[row + 1] ?? height);
            if (x1 <= x0 || y1 <= y0) continue;
            const c = zonesLayout.colors[i];
            const tone = c === null || c === undefined ? null : (theme.groups[c] ?? null);
            // Fondo muy tenue del color de la zona.
            if (tone) {
              ctx.globalAlpha = 0.1;
              ctx.fillStyle = tone;
              ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
            }
            // El nombre, centrado arriba de la parte visible de la zona.
            if (x1 - x0 > 80 && y1 - y0 > 40) {
              ctx.globalAlpha = tone ? 0.9 : 0.55;
              ctx.fillStyle = tone ?? theme.text;
              ctx.letterSpacing = "1.5px";
              ctx.fillText(
                zoneLabel(i).toUpperCase(),
                (x0 + x1) / 2,
                Math.max(y0 + 14, row === 0 ? 58 : 0),
              );
              ctx.letterSpacing = "0px";
            }
          }
        }
        // Bordes de las zonas: continuos y bien marcados (más que los enlaces).
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const x of vx) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        for (const y of vy) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(panX, panY);
      ctx.scale(zoom, zoom);

      // Aristas (tinta): un solo trazo fino; las de la nota resaltada, aparte y con su color.
      ctx.lineWidth = 1 / zoom;
      ctx.strokeStyle = theme.text;
      const ink = theme.light ? 1.8 : 1;
      ctx.globalAlpha = (dim ? 0.03 : 0.075) * ink * edgesIn;
      ctx.beginPath();
      for (const [a, b] of edges) {
        if (dim && (a === hover || b === hover)) continue;
        ctx.moveTo(sim.x[a] ?? 0, sim.y[a] ?? 0);
        ctx.lineTo(sim.x[b] ?? 0, sim.y[b] ?? 0);
      }
      ctx.stroke();
      // Los enlaces de la nota señalada: la misma tinta, más marcada.
      if (dim) {
        ctx.globalAlpha = Math.min(1, 0.32 * ink);
        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 1.2 / zoom;
        ctx.beginPath();
        for (const j of neighbors[hover] ?? []) {
          ctx.moveTo(sim.x[hover] ?? 0, sim.y[hover] ?? 0);
          ctx.lineTo(sim.x[j] ?? 0, sim.y[j] ?? 0);
        }
        ctx.stroke();
      }

      // Nodos: siempre del color de su categoría. Al señalar una, las que no son vecinas se apagan.
      for (let i = 0; i < n; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        const shown = appear(i);
        if (shown <= 0) continue;
        const r = radiusOf(node.degree) * (0.6 + 0.4 * shown);
        const x = sim.x[i] ?? 0;
        const y = sim.y[i] ?? 0;
        const isLit = dim && lit.has(i);
        ctx.globalAlpha = (dim && !isLit ? 0.3 : 1) * shown;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        if (node.ghost) {
          // Sin crear: círculo vacío y punteado (clic para crearla).
          ctx.setLineDash([2 / zoom, 2.5 / zoom]);
          ctx.lineWidth = 1.2 / zoom;
          ctx.strokeStyle = i === hover ? theme.text : theme.node;
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = colorOf(i);
          ctx.fill();
        }
        // La nota abierta lleva un anillo.
        if (i === activeIndex) {
          ctx.globalAlpha = shown;
          ctx.lineWidth = 2 / zoom;
          ctx.strokeStyle = theme.text;
          ctx.beginPath();
          ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Nombres: solo los de la nota señalada y sus vecinas, o todos al acercar mucho.
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const size = 11.5 / Math.max(zoom, 0.6);
      ctx.font = `500 ${size}px ${theme.font}`;
      for (let i = 0; i < n; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        const zoomed = Math.min(
          1,
          Math.max(0, (zoom - LABEL_ZOOM) / (LABEL_ZOOM_FULL - LABEL_ZOOM)),
        );
        const level = lit.has(i) ? 1 : dim ? zoomed * 0.15 : zoomed * 0.75;
        if (level <= 0) continue;
        ctx.globalAlpha = level * appear(i);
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
      if (entering()) {
        dirty = true;
        schedule();
      }
      if (sim.running && !still) schedule();
      else
        for (let i = 0; i < n; i += 1)
          savedPositions.set(nodes[i]?.id ?? "", [sim.x[i] ?? 0, sim.y[i] ?? 0]);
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
      // La ruedita (botón del medio) mueve la vista, haya o no una nota debajo.
      if (e.button === 1) {
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        drag = { kind: "pan", index: -1, x: e.clientX, y: e.clientY, moved: false };
        return;
      }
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
        const node = nodes[index];
        if (!node) return;
        const pins = pinsNow();
        if (moved && zonesOn && !node.ghost) {
          // Con cuadrantes, la nota queda donde se soltó y se etiqueta con su zona (`zona:`).
          const x = sim.x[index] ?? 0;
          const y = sim.y[index] ?? 0;
          sim.fixed[index] = 1;
          savePin(node.id, [x, y]);
          const store = useNotesStore.getState();
          const count = useSettingsStore.getState().settings.notesGraph.count;
          const zone = zoneLabel(zoneAt(count, x, y));
          if ((store.zones[node.id] ?? "").toLowerCase() !== zone.toLowerCase())
            void store.setNoteZone(node.id, zone);
        } else {
          sim.fixed[index] = pins?.[node.id] ? 1 : 0;
        }
        if (!moved) {
          const store = useNotesStore.getState();
          if (node.ghost) void store.openOrCreate(node.label);
          else void store.openNote(node.id);
          onLeave();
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
    // Que la ruedita no active el desplazamiento automático del navegador.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    // Clic derecho sobre una nota soltada: vuelve a acomodarse sola.
    const onContextMenu = (e: MouseEvent) => {
      const index = nodeAt(e.clientX, e.clientY);
      const node = nodes[index];
      if (!node || !zonesOn) return;
      const store = useNotesStore.getState();
      const tagged = zoneOfTag(store.zones[node.id]) >= 0;
      if (!pinsNow()?.[node.id] && !tagged) return;
      e.preventDefault();
      sim.fixed[index] = 0;
      savePin(node.id, null);
      if (tagged) void store.setNoteZone(node.id, null);
      if (!still) sim.reheat(0.3);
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
    canvas.addEventListener("mousedown", onMouseDown);
    canvas.addEventListener("contextmenu", onContextMenu);
    canvas.style.cursor = "grab";
    applyPinsRef.current = () => {
      applyPins();
      if (!still) sim.reheat(0.3);
      else sim.settle();
      redraw();
    };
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
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("contextmenu", onContextMenu);
      for (let i = 0; i < n; i += 1)
        savedPositions.set(nodes[i]?.id ?? "", [sim.x[i] ?? 0, sim.y[i] ?? 0]);
      // Dónde quedó la vista, para volver igual (también después de cerrar la app).
      if (width > 0 && userMoved) {
        const { settings, update } = useSettingsStore.getState();
        const view = {
          x: (width / 2 - panX) / zoom,
          y: (height / 2 - panY) / zoom,
          zoom,
        };
        update({
          notesGraph: { ...settings.notesGraph, vault: useNotesStore.getState().vault, view },
        });
      }
    };
  }, [graph, groups, onLeave, appearance]);

  // Nombres o colores nuevos (desde Ajustes): solo hace falta volver a dibujar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: redibuja cuando cambian las zonas.
  useEffect(() => redrawRef.current(), [layout.names, layout.colors]);

  // Al prender o apagar las zonas, o cambiar cuántas hay, las notas se vuelven a ubicar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo cuando cambia el interruptor o la cantidad.
  useEffect(() => applyPinsRef.current(), [layout.zones, layout.count]);

  const setZones = (zones: boolean) =>
    updateSettings({ notesGraph: { ...layout, zones, vault: layout.vault ?? vault } });
  const unpinAll = () => {
    // Se sueltan todas y se les quita la etiqueta `zona:` (solo las de estos cuadrantes).
    const store = useNotesStore.getState();
    const tagged = Object.entries(store.zones)
      .filter(([, tag]) => zoneOfTag(tag) >= 0)
      .map(([path]) => path);
    updateSettings({ notesGraph: { ...layout, vault, pins: {} } });
    for (const path of tagged) void store.setNoteZone(path, null);
    applyPinsRef.current();
  };

  // Esc vuelve a la nota.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // En un campo de texto, Esc no sale del grafo.
      if (e.target instanceof HTMLInputElement) return;
      onLeave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLeave]);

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

      {/* Arriba a la izquierda: los filtros, y el resto de las opciones en un menú. */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1 rounded-lg border border-navy-800 bg-navy-975/90 p-1 text-caption text-ice/70 backdrop-blur-sm">
        {groups.length > 0 && (
          <FilterMenu
            label={t.graph.categoryFilter}
            value={category}
            onChange={setCategoryFilter}
            options={[
              { value: null, label: t.graph.allCategories, tone: null },
              ...groups.map((g, i) => ({
                value: g,
                label: g,
                tone: i < GROUP_COLORS.length ? `var(${GROUP_COLORS[i]})` : null,
              })),
            ]}
          />
        )}
        {layout.zones && (
          <FilterMenu
            label={t.graph.zoneFilter}
            value={zoneOn ? zoneFilter : null}
            onChange={setZoneFilter}
            options={[
              { value: null, label: t.graph.allZones, tone: null },
              ...Array.from({ length: layout.count }, (_, i) => {
                const c = layout.colors[i] ?? null;
                return {
                  value: i,
                  label: layout.names[i] || t.graph.zone(i + 1),
                  tone: c === null ? null : `var(${GROUP_COLORS[c]})`,
                };
              }),
            ]}
          />
        )}
        <Popover label={t.graph.options} trigger={<OptionsIcon className="size-3.5" />}>
          <fieldset className="m-0 flex gap-px rounded-md border border-navy-800 p-0.5">
            <legend className="sr-only">{t.graph.scope}</legend>
            {([false, true] as const).map((on) => (
              <button
                key={String(on)}
                type="button"
                aria-pressed={local === on}
                disabled={on && !active}
                onClick={() => setLocal(on)}
                className={`flex-1 cursor-pointer rounded border-0 px-2 py-1 disabled:cursor-default disabled:opacity-40 ${
                  local === on
                    ? "bg-navy-800 text-ice"
                    : "bg-transparent text-inherit hover:text-ice"
                }`}
              >
                {on ? t.graph.local : t.graph.global}
              </button>
            ))}
          </fieldset>
          {local ? (
            <label className="flex items-center gap-2 px-1.5 py-1">
              {t.graph.depth}
              <input
                type="range"
                min={1}
                max={3}
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
                className="w-20 accent-[var(--color-electric-400)]"
              />
              <span className="w-3 text-ice tabular-nums">{depth}</span>
            </label>
          ) : (
            <Check label={t.graph.orphans} checked={orphans} onChange={setOrphans} />
          )}
          <Check label={t.graph.ghosts} checked={ghosts} onChange={setGhosts} />
          <Check label={t.graph.zones} checked={layout.zones} onChange={setZones} />
          {layout.zones && pinCount > 0 && (
            <button
              type="button"
              onClick={unpinAll}
              className="cursor-pointer rounded border-0 bg-transparent px-1.5 py-1 text-left text-inherit hover:bg-ice/5 hover:text-ice"
            >
              {t.graph.unpinAll}
            </button>
          )}
        </Popover>
      </div>

      <div className="absolute top-3 right-3 flex items-center gap-1">
        <IconButton label={t.graph.fit} onClick={() => fitRef.current()}>
          <FitIcon className="size-3.5" />
        </IconButton>
      </div>

      {/* Leyenda de colores por categoría, y qué nota hay bajo el puntero. */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[60%] flex-wrap gap-x-3 gap-y-1 text-caption text-ice/60">
        {groups.slice(0, GROUP_COLORS.length).map((g, i) =>
          shownGroups.has(g.toLowerCase()) ? (
            <span key={g} className="flex items-center gap-1.5">
              <span
                className="size-2 rounded-full"
                style={{ background: `var(${GROUP_COLORS[i]})` }}
              />
              {g}
            </span>
          ) : null,
        )}
        {uncategorized && (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-ice/60" />
            {t.graph.uncategorized}
          </span>
        )}
      </div>
      <div className="pointer-events-none absolute right-3 bottom-3 text-right text-caption text-ice/50">
        {hoveredNode ? (
          <span className="text-ice">
            {hoveredNode.ghost ? t.graph.ghost(hoveredNode.label) : hoveredNode.id}
            {" · "}
            {t.graph.links(hoveredNode.degree)}
          </span>
        ) : layout.zones ? (
          t.graph.unpinHint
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

/**
 * Elegir qué zona se ve: un botón con el color y el nombre de la zona, y una lista propia
 * (no el desplegable del sistema). Flechas para moverse, Enter para elegir, Esc para cerrar.
 */
/** Cierra un menú con un clic afuera; al abrir, enfoca lo que diga `focus`. */
function useMenu(focus: string) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(focus)?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open, focus]);
  // Flechas: mueven el foco entre los botones del menú. Esc: cierra sin salir del grafo.
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input") ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") items[Math.min(items.length - 1, at + 1)]?.focus();
    else if (e.key === "ArrowUp") items[Math.max(0, at - 1)]?.focus();
    else if (e.key === "Escape") setOpen(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return { open, setOpen, rootRef, menuRef, onKey };
}

const menuPanel =
  "absolute top-full left-0 z-20 mt-1.5 flex min-w-[190px] flex-col gap-px rounded-lg border border-navy-800 bg-navy-975 p-1 text-caption shadow-pop";

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="8"
      height="8"
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none opacity-60 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
    >
      <path d="M2 3.5l3 3 3-3" />
    </svg>
  );
}

type FilterOption<T> = { value: T | null; label: string; tone: string | null };

/**
 * Un filtro del grafo (categoría o zona): un botón con el color y el nombre de lo elegido, y una
 * lista propia (no el desplegable del sistema). Flechas para moverse, Enter elige, Esc cierra.
 */
function FilterMenu<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: FilterOption<T>[];
  onChange: (value: T | null) => void;
}) {
  const { open, setOpen, rootRef, menuRef, onKey } = useMenu('[aria-pressed="true"]');
  const current = options.find((o) => o.value === value) ?? options[0];
  const dot = (o: FilterOption<T> | undefined) => (
    <span
      aria-hidden
      className={`size-2 flex-none rounded-full ${o?.tone ? "" : o?.value === null ? "bg-ice/40" : "border border-ice/40"}`}
      style={o?.tone ? { background: o.tone } : undefined}
    />
  );
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? ""}`}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-6 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-md border px-2 text-caption transition-colors duration-150 focus-visible:outline-1 focus-visible:outline-electric-400 motion-reduce:transition-none ${
          open || value !== null
            ? "border-ice/20 bg-navy-800 text-ice"
            : "border-transparent bg-transparent text-inherit hover:bg-ice/5 hover:text-ice"
        }`}
      >
        {dot(current)}
        <span className="truncate">{current?.label}</span>
        <Chevron open={open} />
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: solo reparte las flechas entre sus botones.
        <div ref={menuRef} onKeyDown={onKey} className={menuPanel}>
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <button
                key={String(o.value)}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex h-7 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left outline-none hover:bg-ice/[0.07] hover:text-ice focus-visible:bg-ice/[0.07] focus-visible:text-ice ${
                  selected ? "text-ice" : "text-ice/75"
                } ${i === 0 && options.length > 1 ? "mb-1" : ""}`}
              >
                {dot(o)}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {selected && (
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="flex-none"
                  >
                    <path d="M2 5.2l2 2 4-4.4" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Un botón de ícono que abre un panel flotante (las opciones del grafo). */
function Popover({
  label,
  trigger,
  children,
}: {
  label: string;
  trigger: React.ReactNode;
  children: React.ReactNode;
}) {
  const { open, setOpen, rootRef, menuRef, onKey } = useMenu("button:not(:disabled), input");
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 transition-colors duration-150 focus-visible:outline-1 focus-visible:outline-electric-400 motion-reduce:transition-none ${
          open
            ? "border-ice/20 bg-navy-800 text-ice"
            : "border-transparent bg-transparent text-inherit hover:bg-ice/5 hover:text-ice"
        }`}
      >
        {trigger}
        <Chevron open={open} />
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: solo reparte las flechas entre sus controles.
        <div ref={menuRef} onKeyDown={onKey} className={`${menuPanel} gap-1 p-1.5 text-ice/75`}>
          {children}
        </div>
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
