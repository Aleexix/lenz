import {
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleX,
  Columns2,
  FolderTree,
  GitBranch,
  Group,
  ListMinus,
  ListPlus,
  LoaderCircle,
  Minimize2,
  Pencil,
  Plus,
  Rows2,
  SquareTerminal,
  Ungroup,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  memo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec } from "@/lib/ipc";
import { middleClickClose } from "@/lib/middle-click-close";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import type { SidebarView } from "@/stores/explorer-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { clusterTabs, TAB_COLORS, type TabCluster, type TabColor } from "./tab-groups";
import type { TabStatus } from "./tab-status";

/**
 * Color de cada grupo de pestañas: tonos medios que se leen sobre la barra clara y la oscura. La
 * etiqueta lleva el texto oscuro encima (contraste de 4.5:1 o más con todos).
 */
export const TAB_COLOR_HEX: Record<TabColor, string> = {
  blue: "#5b8def",
  red: "#f0645c",
  yellow: "#e2b13c",
  green: "#3fb27f",
  pink: "#e66aa8",
  purple: "#a07cf0",
  cyan: "#3fb8cc",
  orange: "#f08a3c",
  grey: "#9aa0a6",
};

/** Menú contextual abierto: el de una pestaña, o el editor de un grupo. */
type Popup =
  | { kind: "tab"; sessionId: string; x: number; y: number }
  | { kind: "cluster"; clusterId: string; x: number; y: number };

/** Posición del menú en la ventana, sin salirse por la derecha ni por abajo. */
const popupStyle = (x: number, y: number, width: number): CSSProperties => ({
  left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
  top: Math.min(y, window.innerHeight - 320),
});

export type StripTab = {
  sessionId: string;
  /** Nombre visible (el título, o "Terminal N"). */
  label: string;
  /** Título guardado en el daemon (lo que se edita al renombrar). */
  title: string;
  cwd: string;
  exited: boolean;
  exitCode: number | null;
  /** Agente (`claude`, `codex`…) o `null` si es una shell. */
  provider: string | null;
  status: TabStatus | null;
  /** Se está abriendo: la pestaña aparece al instante, antes de que responda el daemon. */
  pending?: boolean;
};

/**
 * Lo que la barra le pide a la vista. Las funciones no cambian entre renders (las da la vista con
 * identidad estable): así la barra y sus pestañas solo se vuelven a dibujar si cambian sus datos.
 */
export type TabBarHandlers = {
  select: (sessionId: string) => void;
  close: (sessionId: string) => void;
  rename: (sessionId: string, title: string) => void;
  /** Abre una terminal en el panel: la shell, o el agente de `launch`. */
  newTerminal: (groupId: string, launch?: LaunchSpec, provider?: string) => void;
  /** Abre una shell en un panel nuevo a ese lado. */
  split: (groupId: string, zone: "right" | "bottom") => void;
  /** Une el panel con el vecino. */
  merge: (groupId: string) => void;
  showSidebar: (view: SidebarView) => void;
  /** Empieza a arrastrar una pestaña (a otro panel, a un borde para dividir, o para reordenar). */
  tabPointerDown: (e: ReactPointerEvent, sessionId: string) => void;
  /** Empieza a arrastrar un grupo del navegador entero desde su etiqueta. */
  clusterPointerDown: (e: ReactPointerEvent, clusterId: string) => void;
};

type TerminalTabsProps = {
  groupId: string;
  tabs: StripTab[];
  activeId: string | null;
  /** El panel tiene el foco: su pestaña activa lleva la línea azul. */
  focused: boolean;
  handlers: TabBarHandlers;
  /** Hay vista dividida: se puede unir este panel con el vecino. */
  canMerge: boolean;
  /**
   * Botones del explorador y de git (solo en el panel de arriba a la izquierda): lo que muestra
   * la barra lateral, o `null` si está cerrada. Sin definir en los demás paneles.
   */
  sidebarView?: SidebarView | null;
  draggingId: string | null;
  draggingClusterId: string | null;
  /** Dónde caería en esta barra la pestaña arrastrada (se marca con una línea). */
  dropIndex: number | null;
};

/** Botón de la barra lateral (explorador o git); `on` si es lo que se está viendo. */
function SidebarButton({
  label,
  on,
  onClick,
  children,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <IconButton label={label} pressed={on} onClick={onClick} className="my-auto">
      {children}
    </IconButton>
  );
}

const actionButton =
  "flex h-6 min-w-6 flex-none cursor-pointer items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-1 text-ice/70 transition-[background-color,color,scale] duration-150 ease-out hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none";

/** Tamaño de los íconos de la barra (Lucide, trazo 2). */
const glyph = "size-[15px]";

/**
 * Pestañas de un panel de la vista Terminal: se reparten el ancho (entre 144 y 240 px) y, cuando no
 * caben, se desplazan con la rueda del mouse; un degradado avisa de qué lado hay más y "⌄ +N" abre
 * la lista completa.
 */
export const TerminalTabs = memo(function TerminalTabs({
  groupId,
  tabs,
  activeId,
  focused,
  handlers,
  canMerge,
  sidebarView,
  draggingId,
  draggingClusterId,
  dropIndex,
}: TerminalTabsProps) {
  const { select: onSelect, close: onClose } = handlers;
  const onNew = (launch?: LaunchSpec, provider?: string) =>
    handlers.newTerminal(groupId, launch, provider);
  const onMerge = canMerge ? () => handlers.merge(groupId) : null;
  const sidebar =
    sidebarView === undefined ? null : { view: sidebarView, onShow: handlers.showSidebar };
  const messages = useT();
  const t = messages.terminal;
  const explorerKeys = useShortcutLabel("terminalExplorer");
  const [editingId, setEditingId] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ start: false, end: false, hidden: 0 });

  // Qué lado tiene pestañas fuera de la vista (para el degradado) y cuántas son (para "+N").
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tabs` cambia el ancho del contenido.
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const left = el.scrollLeft;
      const right = left + el.clientWidth;
      let hidden = 0;
      for (const tab of el.querySelectorAll<HTMLElement>("[data-tab-id]")) {
        if (tab.offsetLeft < left - 4 || tab.offsetLeft + tab.offsetWidth > right + 4) hidden++;
      }
      const next = { start: left > 1, end: left < max - 1, hidden };
      setOverflow((o) =>
        o.start === next.start && o.end === next.end && o.hidden === next.hidden ? o : next,
      );
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // La rueda vertical también desplaza las pestañas (no hay barra de desplazamiento visible).
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("scroll", measure);
      el.removeEventListener("wheel", onWheel);
      observer.disconnect();
    };
  }, [tabs.length]);

  // La pestaña activa siempre a la vista.
  useEffect(() => {
    if (!activeId) return;
    const el = stripRef.current?.querySelector<HTMLElement>(
      `[data-tab-id="${activeId}"], [data-pending-id="${activeId}"]`,
    );
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId]);

  const single = tabs.length === 1;
  const clusters = useWorkspaceStore((s) => s.clusters);
  const clusterOf = useWorkspaceStore((s) => s.clusterOf);
  const [popup, setPopup] = useState<Popup | null>(null);

  /** La barra en tramos: pestañas sueltas y grupos del navegador (seguidos, por `tidy`). */
  type Segment =
    | { kind: "tab"; tab: StripTab; index: number }
    | {
        kind: "cluster";
        id: string;
        cluster: TabCluster;
        tabs: { tab: StripTab; index: number }[];
      };
  const segments: Segment[] = [];
  tabs.forEach((tab, index) => {
    const cid = clusterOf[tab.sessionId];
    const cluster = cid ? clusters[cid] : undefined;
    const prev = segments[segments.length - 1];
    if (!cid || !cluster) segments.push({ kind: "tab", tab, index });
    else if (prev?.kind === "cluster" && prev.id === cid) prev.tabs.push({ tab, index });
    else segments.push({ kind: "cluster", id: cid, cluster, tabs: [{ tab, index }] });
  });

  // Al expandir un grupo, sus pestañas entran deslizándose desde la etiqueta (salvo la activa, que
  // ya se veía). Sin dependencias: compara con lo que se dibujó en la pasada anterior.
  const seenRef = useRef<{ ids: Set<string>; collapsed: Record<string, boolean> } | null>(null);
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const nodes = [...el.querySelectorAll<HTMLElement>("[data-tab-id]")];
    const prev = seenRef.current;
    seenRef.current = {
      ids: new Set(nodes.map((n) => n.dataset.tabId ?? "")),
      collapsed: Object.fromEntries(Object.entries(clusters).map(([id, c]) => [id, c.collapsed])),
    };
    if (!prev || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const expanded = new Set(
      Object.entries(clusters)
        .filter(([id, c]) => prev.collapsed[id] && !c.collapsed)
        .map(([id]) => id),
    );
    if (expanded.size === 0) return;
    let order = 0;
    for (const node of nodes) {
      const id = node.dataset.tabId ?? "";
      const cid = clusterOf[id];
      if (prev.ids.has(id) || !cid || !expanded.has(cid)) continue;
      node.animate(
        [
          { opacity: 0, transform: "translateX(-8px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 180,
          delay: Math.min(order++, 5) * 25,
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
          fill: "backwards",
        },
      );
    }
  });

  /** Contraído: solo la etiqueta (y la activa, si no hubo otra a la que pasar). */
  const shownOf = (seg: Extract<Segment, { kind: "cluster" }>) =>
    seg.tabs.filter(({ tab }) => !seg.cluster.collapsed || tab.sessionId === activeId);
  const lastSeg = segments[segments.length - 1];
  const lastShown =
    lastSeg?.kind === "tab" ? lastSeg.index : lastSeg ? shownOf(lastSeg).at(-1)?.index : undefined;

  /**
   * Flechas, Inicio y Fin mueven el foco entre las pestañas y las etiquetas de grupo (patrón
   * `tablist`: solo la activa está en el orden de Tab). Enter o Espacio la elige.
   */
  const onStripKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const items = [...(stripRef.current?.querySelectorAll<HTMLElement>("[data-tab-nav]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at === -1 || items.length === 0) return;
    e.preventDefault();
    const last = items.length - 1;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? last
          : (at + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  // Estables mientras no cambien los de la vista: así `Tab` (memo) no se redibuja por ellos.
  const tabHandlers = useMemo<TabHandlers>(
    () => ({
      select: handlers.select,
      close: handlers.close,
      pointerDown: handlers.tabPointerDown,
      menu: (sessionId, x, y) => setPopup({ kind: "tab", sessionId, x, y }),
      startEditing: setEditingId,
      finishEditing: (sessionId, title) => {
        setEditingId(null);
        if (title !== null) handlers.rename(sessionId, title);
      },
    }),
    [handlers],
  );

  const renderTab = (tab: StripTab, index: number) =>
    tab.pending ? (
      <PendingTab
        key={tab.sessionId}
        tab={tab}
        last={index === lastShown}
        selected={tab.sessionId === activeId}
        indicator={tab.sessionId === activeId && !single}
        focused={focused && tab.sessionId === activeId}
      />
    ) : (
      <Tab
        key={tab.sessionId}
        tab={tab}
        index={index}
        last={index === lastShown}
        indicator={tab.sessionId === activeId && !single}
        // Solo lo usa la línea de la activa: a las demás no les cambia nada.
        focused={focused && tab.sessionId === activeId}
        dragging={tab.sessionId === draggingId}
        dropBefore={dropIndex === index}
        dropAfter={dropIndex === tabs.length && index === lastShown}
        selected={tab.sessionId === activeId}
        editing={tab.sessionId === editingId}
        h={tabHandlers}
      />
    );

  return (
    <div className="flex h-[34px] select-none items-stretch border-navy-800 border-b bg-navy-975">
      {sidebar && (
        <div className="flex flex-none gap-0.5 border-navy-800 border-r px-1">
          <SidebarButton
            label={`${t.showExplorer} (${explorerKeys})`}
            on={sidebar.view === "files"}
            onClick={() => sidebar.onShow("files")}
          >
            <FolderTree aria-hidden="true" className={glyph} />
          </SidebarButton>
          <SidebarButton
            label={messages.git.show}
            on={sidebar.view === "git"}
            onClick={() => sidebar.onShow("git")}
          >
            <GitBranch aria-hidden="true" className={glyph} />
          </SidebarButton>
        </div>
      )}

      {/* Las pestañas, el "+" pegado a la última (como en el navegador) y el resto de la barra,
          que también recibe una pestaña soltada al final. */}
      <div data-lenz-tablist={groupId} data-tab-count={tabs.length} className="flex min-w-0 flex-1">
        <div
          ref={stripRef}
          role="tablist"
          aria-label={t.tabs}
          onKeyDown={onStripKeyDown}
          className="flex min-w-0 flex-[0_1_auto] items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{
            maskImage: `linear-gradient(to right, transparent 0, #000 ${overflow.start ? 40 : 0}px, #000 calc(100% - ${overflow.end ? 40 : 0}px), transparent 100%)`,
          }}
        >
          {segments.map((seg) => {
            if (seg.kind === "tab") return renderTab(seg.tab, seg.index);
            const color = TAB_COLOR_HEX[seg.cluster.color];
            const shown = shownOf(seg);
            return (
              <div
                key={seg.id}
                className="relative flex flex-none items-stretch"
                style={{ "--tg": color } as CSSProperties}
              >
                <ClusterChip
                  cluster={seg.cluster}
                  count={seg.tabs.length}
                  dragging={seg.id === draggingClusterId}
                  onPointerDown={(e) => handlers.clusterPointerDown(e, seg.id)}
                  onToggle={() => useWorkspaceStore.getState().toggleCluster(seg.id)}
                  onEdit={(x, y) => setPopup({ kind: "cluster", clusterId: seg.id, x, y })}
                />
                {shown.map(({ tab, index }) => renderTab(tab, index))}
                {/* La línea del color del grupo, por debajo de sus pestañas. */}
                <span
                  aria-hidden
                  className={`pointer-events-none absolute bottom-0 left-1 h-[2px] rounded-full bg-[var(--tg)] ${shown.length > 0 ? "right-1" : "w-0"}`}
                />
              </div>
            );
          })}
        </div>
        <div className="flex flex-none items-center px-1">
          <NewTerminalMenu onNew={onNew} />
        </div>
        <div className="min-w-2 flex-1" />
      </div>
      {overflow.hidden > 0 && (
        <AllTabsMenu tabs={tabs} activeId={activeId} hidden={overflow.hidden} onSelect={onSelect} />
      )}
      {popup?.kind === "tab" && (
        <TabMenu
          sessionId={popup.sessionId}
          x={popup.x}
          y={popup.y}
          onClose={() => setPopup(null)}
          onOpenEditor={(clusterId) =>
            setPopup({ kind: "cluster", clusterId, x: popup.x, y: popup.y })
          }
          onRename={() => setEditingId(popup.sessionId)}
          onCloseTab={() => onClose(popup.sessionId)}
        />
      )}
      {popup?.kind === "cluster" && clusters[popup.clusterId] && (
        <ClusterEditor
          clusterId={popup.clusterId}
          cluster={clusters[popup.clusterId] as TabCluster}
          x={popup.x}
          y={popup.y}
          onClose={() => setPopup(null)}
          onCloseTabs={(ids) => {
            for (const id of ids) onClose(id);
          }}
        />
      )}

      <div className="flex flex-none items-center gap-0.5 border-navy-800 border-l px-1.5">
        <IconButton
          label={t.splitRight}
          disabled={!hasBackend()}
          onClick={() => handlers.split(groupId, "right")}
        >
          <Columns2 aria-hidden="true" className={glyph} />
        </IconButton>
        <IconButton
          label={t.splitDown}
          disabled={!hasBackend()}
          onClick={() => handlers.split(groupId, "bottom")}
        >
          <Rows2 aria-hidden="true" className={glyph} />
        </IconButton>
        {onMerge && (
          <IconButton label={t.merge} onClick={onMerge}>
            <Minimize2 aria-hidden="true" className={glyph} />
          </IconButton>
        )}
      </div>
    </div>
  );
});

/**
 * Junto al nombre, el estado del agente con su propia forma (se entiende sin ver el color): girando
 * mientras trabaja, "!" si te necesita, check si terminó, ✕ si falló.
 */
export function StatusMark({ status, label }: { status: TabStatus; label: string }) {
  const common = { role: "img", "aria-label": label, strokeWidth: 2.25 } as const;
  if (status === "working") {
    return (
      <LoaderCircle
        {...common}
        className="size-[13px] flex-none animate-spin text-electric-400 motion-reduce:animate-none"
      />
    );
  }
  if (status === "needsInput") {
    return <CircleAlert {...common} className="size-[13px] flex-none text-warn" />;
  }
  if (status === "done")
    return <CircleCheck {...common} className="size-[13px] flex-none text-ok" />;
  return <CircleX {...common} className="size-[13px] flex-none text-err" />;
}

/** Ícono de una pestaña: el logo del agente, o el de una shell. */
export function TabIcon({ provider, dim }: { provider: string | null; dim: boolean }) {
  if (provider) {
    return <ProviderLogo provider={provider} size={13} className={dim ? "opacity-60" : ""} />;
  }
  return (
    <SquareTerminal
      aria-hidden="true"
      strokeWidth={2}
      className={`size-[14px] flex-none ${dim ? "text-ice/60" : "text-ice"}`}
    />
  );
}

/** "⌄ +N": la lista de todas las pestañas del panel, con su estado, para ir a una que no se ve. */
function AllTabsMenu({
  tabs,
  activeId,
  hidden,
  onSelect,
}: {
  tabs: StripTab[];
  activeId: string | null;
  hidden: number;
  onSelect: (sessionId: string) => void;
}) {
  const t = useT().terminal;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const clusters = useWorkspaceStore((s) => s.clusters);
  const clusterOf = useWorkspaceStore((s) => s.clusterOf);
  useDismiss(open, rootRef, () => setOpen(false));
  return (
    <div ref={rootRef} className="relative flex flex-none items-center pl-0.5">
      <button
        type="button"
        aria-label={t.allTabs(hidden)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t.allTabs(hidden)}
        className={actionButton}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronDown aria-hidden="true" className="size-3.5" />
        <span className="font-mono text-caption tabular-nums">+{hidden}</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.tabs}
          className="lenz-pop absolute top-[calc(100%+6px)] right-0 z-40 flex max-h-[360px] w-64 origin-top-right flex-col overflow-y-auto overscroll-contain rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-pop"
        >
          <MenuHeading>{t.tabsCount(tabs.length)}</MenuHeading>
          {tabs.map((tab, i) => {
            const cid = clusterOf[tab.sessionId];
            const cluster = cid ? clusters[cid] : undefined;
            const prev = tabs[i - 1];
            // Las de un grupo van seguidas (`tidy`): el encabezado va antes de la primera.
            const first = cluster && (!prev || clusterOf[prev.sessionId] !== cid);
            return (
              <Fragment key={tab.sessionId}>
                {first && <ClusterHeading cluster={cluster} />}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onSelect(tab.sessionId);
                  }}
                  style={cluster ? ({ "--tg": TAB_COLOR_HEX[cluster.color] } as CSSProperties) : {}}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border-0 py-1.5 pr-2 text-left text-body text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none pl-2 ${cluster ? "shadow-[inset_2px_0_0_var(--tg)]" : ""} ${tab.sessionId === activeId ? "bg-navy-800" : "bg-transparent"}`}
                >
                  <TabIcon provider={tab.provider} dim={false} />
                  <span className="min-w-0 flex-1 truncate">{tab.label}</span>
                  {tab.status && <StatusMark status={tab.status} label={t.status[tab.status]} />}
                </button>
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** En la lista "⌄ +N", el grupo de las pestañas que siguen: su color, su nombre y si está contraído. */
function ClusterHeading({ cluster }: { cluster: TabCluster }) {
  const t = useT().terminal.groups;
  return (
    <div className="mx-2 mt-1.5 mb-0.5 flex items-center gap-1.5 text-caption text-ice/60">
      <span
        aria-hidden
        className="size-2 flex-none rounded-full"
        style={{ background: TAB_COLOR_HEX[cluster.color] }}
      />
      <span className="min-w-0 truncate font-medium">{cluster.name.trim() || t.unnamed}</span>
      {cluster.collapsed && <span>· {t.collapsed}</span>}
    </div>
  );
}

/** Shift+F10 o la tecla de menú: abren el menú contextual desde el teclado. */
const isMenuKey = (e: { key: string; shiftKey: boolean }) =>
  e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");

/**
 * Cierra un menú al hacer clic fuera o con Escape. Mientras está abierto, las flechas (e Inicio y
 * Fin) recorren sus opciones; al cerrarse, el foco vuelve a donde estaba (si no se fue a otro lado).
 */
function useDismiss(open: boolean, rootRef: { current: HTMLElement | null }, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        closeRef.current();
        return;
      }
      const root = rootRef.current;
      if (!root || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const items = [...root.querySelectorAll<HTMLElement>("[role=menuitem]")];
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const last = items.length - 1;
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? last
            : e.key === "ArrowDown"
              ? (at + 1) % items.length
              : (at - 1 + items.length) % items.length;
      items[next]?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      // Si el foco se quedó sin dueño (el menú ya no está), vuelve al botón o pestaña que lo abrió.
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body)) opener.focus();
    };
  }, [open, rootRef]);
}

/** "+ ▾": una shell o uno de los agentes instalados (Ajustes > Proveedores). */
function NewTerminalMenu({ onNew }: { onNew: (launch?: LaunchSpec, provider?: string) => void }) {
  const t = useT().terminal;
  const newKeys = useShortcutLabel("terminalNew");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const agents = useInstalledAgents(open);

  useDismiss(open, rootRef, () => setOpen(false));

  const pick = (launch?: LaunchSpec, provider?: string) => {
    setOpen(false);
    onNew(launch, provider);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={t.newMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${t.newTerminal} (${newKeys})`}
        className={actionButton}
        disabled={!hasBackend()}
        onClick={() => setOpen((o) => !o)}
      >
        <Plus aria-hidden="true" className={glyph} />
        <ChevronDown aria-hidden="true" className="size-3 text-ice/60" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.newMenu}
          className="lenz-pop absolute top-[calc(100%+6px)] left-0 z-40 flex w-64 origin-top-left flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-pop"
        >
          <MenuHeading>{t.menuShell}</MenuHeading>
          <MenuItem
            icon={<TabIcon provider={null} dim={false} />}
            label={t.newTerminal}
            detail={t.shellDetail}
            keys={newKeys}
            onClick={() => pick()}
          />
          <MenuHeading>{t.menuAgents}</MenuHeading>
          {agents.length === 0 && (
            <p className="m-0 mx-2 mb-1.5 text-caption text-ice/60">{t.noAgents}</p>
          )}
          {agents.map((agent) => (
            <MenuItem
              key={agent.id}
              icon={<ProviderLogo provider={agent.provider} size={13} />}
              label={agent.name}
              detail={t.agentDetail(agent.command)}
              onClick={() => pick(launchSpec(agent), agent.provider)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MenuHeading({ children }: { children: string }) {
  return (
    <h5 className="mx-2 mt-1.5 mb-1 font-medium text-caption text-ice/60 uppercase tracking-[0.06em]">
      {children}
    </h5>
  );
}

function MenuItem({
  icon,
  label,
  detail,
  keys,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  detail: string;
  keys?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-body text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none"
    >
      <span className="grid size-[22px] flex-none place-items-center rounded-md bg-navy-800">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label}</span>
        <span className="block truncate text-caption text-ice/60">{detail}</span>
      </span>
      {keys && <kbd className="font-mono text-caption text-ice/60">{keys}</kbd>}
    </button>
  );
}

/**
 * Etiqueta de un grupo de pestañas, como en el navegador: el color con el nombre (o solo el color
 * si no tiene). Clic contrae o expande; clic derecho (o doble clic) abre el editor.
 */
function ClusterChip({
  cluster,
  count,
  dragging,
  onPointerDown,
  onToggle,
  onEdit,
}: {
  cluster: TabCluster;
  count: number;
  dragging: boolean;
  onPointerDown: (e: ReactPointerEvent) => void;
  onToggle: () => void;
  onEdit: (x: number, y: number) => void;
}) {
  const t = useT().terminal.groups;
  const name = cluster.name.trim();
  const edit = (e: ReactMouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    onEdit(box.left, box.bottom + 6);
  };
  return (
    <button
      type="button"
      aria-expanded={!cluster.collapsed}
      aria-label={t.chip(name || t.unnamed, count, cluster.collapsed)}
      title={`${name || t.unnamed}\n${t.chipHint}`}
      data-tab-nav
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onClick={onToggle}
      onContextMenu={edit}
      onDoubleClick={edit}
      onKeyDown={(e) => {
        if (isMenuKey(e)) edit(e);
      }}
      className={`mx-1 my-auto flex h-[22px] max-w-40 flex-none cursor-pointer items-center gap-1 rounded-lg border-0 bg-[var(--tg)] px-2 font-semibold text-[#0b0c0e] text-small transition-[filter,scale] duration-150 ease-out hover:brightness-110 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-1 active:scale-[0.96] motion-reduce:transition-none ${dragging ? "opacity-40" : ""}`}
    >
      {name ? <span className="truncate">{name}</span> : <span className="size-2 rounded-full" />}
      {cluster.collapsed && (
        <span className="rounded-md bg-black/15 px-1 font-mono text-caption tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}

const menuItem =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-body text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none";
const menuPanel =
  "lenz-pop fixed z-50 flex flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-pop";

/** Clic derecho sobre una pestaña: grupos del navegador, cambiar el nombre y cerrar. */
function TabMenu({
  sessionId,
  x,
  y,
  onClose,
  onOpenEditor,
  onRename,
  onCloseTab,
}: {
  sessionId: string;
  x: number;
  y: number;
  onClose: () => void;
  /** Recién creado un grupo, se abre su editor para darle nombre (como el navegador). */
  onOpenEditor: (clusterId: string) => void;
  onRename: () => void;
  onCloseTab: () => void;
}) {
  const t = useT().terminal.groups;
  const rootRef = useRef<HTMLDivElement>(null);
  const clusters = useWorkspaceStore((s) => s.clusters);
  const own = useWorkspaceStore((s) => s.clusterOf[sessionId]);
  useDismiss(true, rootRef, onClose);
  const store = useWorkspaceStore.getState;
  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  const others = Object.entries(clusters).filter(([id]) => id !== own);
  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label={t.menu}
      className={`${menuPanel} w-60 origin-top-left`}
      style={popupStyle(x, y, 240)}
    >
      <button
        type="button"
        role="menuitem"
        className={menuItem}
        onClick={() => {
          const id = store().newCluster(sessionId);
          if (id) onOpenEditor(id);
          else onClose();
        }}
      >
        <Group aria-hidden="true" className="size-[15px] text-ice/60" />
        {t.newGroup}
      </button>
      {others.length > 0 && (
        <>
          <MenuHeading>{t.moveTo}</MenuHeading>
          {others.map(([id, c]) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              className={menuItem}
              onClick={run(() => store().addToCluster(sessionId, id))}
            >
              <span
                aria-hidden
                className="ml-0.5 size-2.5 flex-none rounded-full"
                style={{ background: TAB_COLOR_HEX[c.color] }}
              />
              <span className={`min-w-0 flex-1 truncate ${c.name.trim() ? "" : "text-ice/60"}`}>
                {c.name.trim() || t.unnamed}
              </span>
              <ListPlus aria-hidden="true" className="size-[15px] text-ice/60" />
            </button>
          ))}
        </>
      )}
      {own && (
        <button
          type="button"
          role="menuitem"
          className={menuItem}
          onClick={run(() => store().removeFromCluster(sessionId))}
        >
          <ListMinus aria-hidden="true" className="size-[15px] text-ice/60" />
          {t.remove}
        </button>
      )}
      <span aria-hidden className="mx-2 my-1 h-px bg-navy-800" />
      <button type="button" role="menuitem" className={menuItem} onClick={run(onRename)}>
        <Pencil aria-hidden="true" className="size-[15px] text-ice/60" />
        {t.rename}
      </button>
      <button type="button" role="menuitem" className={menuItem} onClick={run(onCloseTab)}>
        <X aria-hidden="true" className="size-[15px] text-ice/60" />
        {t.closeTab}
      </button>
    </div>
  );
}

/** Editor de un grupo de pestañas: nombre, color, desagrupar y cerrar todas sus pestañas. */
function ClusterEditor({
  clusterId,
  cluster,
  x,
  y,
  onClose,
  onCloseTabs,
}: {
  clusterId: string;
  cluster: TabCluster;
  x: number;
  y: number;
  onClose: () => void;
  onCloseTabs: (sessionIds: string[]) => void;
}) {
  const t = useT().terminal.groups;
  const rootRef = useRef<HTMLDivElement>(null);
  const store = useWorkspaceStore.getState;
  useDismiss(true, rootRef, onClose);
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t.editor}
      className={`${menuPanel} w-64 origin-top-left gap-2 p-2.5`}
      style={popupStyle(x, y, 256)}
    >
      <Input
        autoFocus
        aria-label={t.name}
        placeholder={t.name}
        defaultValue={cluster.name}
        maxLength={40}
        onChange={(e) => store().updateCluster(clusterId, { name: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") onClose();
        }}
        size="sm"
      />
      <div role="radiogroup" aria-label={t.color} className="flex justify-between px-0.5">
        {TAB_COLORS.map((c) => (
          // biome-ignore lint/a11y/useSemanticElements: muestras de color, no un formulario.
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={cluster.color === c}
            aria-label={t.colors[c]}
            title={t.colors[c]}
            onClick={() => store().updateCluster(clusterId, { color: c })}
            className="grid size-[22px] cursor-pointer place-items-center rounded-full border-0 transition-[scale] duration-150 ease-out hover:scale-110 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-1 active:scale-95 motion-reduce:transition-none"
            style={{ background: TAB_COLOR_HEX[c] }}
          >
            {cluster.color === c && <Check aria-hidden="true" className="size-3 text-[#0b0c0e]" />}
          </button>
        ))}
      </div>
      <span aria-hidden className="h-px bg-navy-800" />
      <div className="-mx-1.5 -mb-1.5 flex flex-col">
        <button
          type="button"
          className={menuItem}
          onClick={() => {
            onClose();
            store().ungroup(clusterId);
          }}
        >
          <Ungroup aria-hidden="true" className="size-[15px] text-ice/60" />
          {t.ungroup}
        </button>
        <button
          type="button"
          className={menuItem}
          onClick={() => {
            const ids = clusterTabs(store(), clusterId);
            onClose();
            onCloseTabs(ids);
          }}
        >
          <X aria-hidden="true" className="size-[15px] text-ice/60" />
          {t.closeGroup}
        </button>
      </div>
    </div>
  );
}

type TabProps = {
  tab: StripTab;
  /** La última que se dibuja en la barra: no lleva el borde derecho. */
  last: boolean;
  /** Posición en la barra (cuenta también las de los grupos contraídos). */
  index: number;
  /** Línea de 2 px abajo: la pestaña activa, si el panel tiene más de una. */
  indicator: boolean;
  focused: boolean;
  dragging: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  selected: boolean;
  editing: boolean;
  h: TabHandlers;
};

/** Lo que hace una pestaña, por id de sesión (estable: ver `tabHandlers`). */
type TabHandlers = {
  select: (sessionId: string) => void;
  close: (sessionId: string) => void;
  pointerDown: (e: ReactPointerEvent, sessionId: string) => void;
  /** Clic derecho, Shift+F10 o la tecla de menú: el menú con los grupos de pestañas, en (x, y). */
  menu: (sessionId: string, x: number, y: number) => void;
  startEditing: (sessionId: string) => void;
  /** `null` = se canceló o el nombre no cambió. */
  finishEditing: (sessionId: string, title: string | null) => void;
};

/** Igual que `MAX_TITLE_CHARS` en `crates/lenz-daemon/src/session.rs`. */
const MAX_TITLE_CHARS = 60;

const Tab = memo(function Tab({
  tab,
  last,
  index,
  indicator,
  focused,
  dragging,
  dropBefore,
  dropAfter,
  selected,
  editing,
  h,
}: TabProps) {
  const id = tab.sessionId;
  const onSelect = () => h.select(id);
  const onClose = () => h.close(id);
  const middleClose = middleClickClose(onClose);
  const onPointerDown = (e: ReactPointerEvent) => h.pointerDown(e, id);
  const onMenu = (x: number, y: number) => h.menu(id, x, y);
  const onStartEditing = () => h.startEditing(id);
  const onFinishEditing = (title: string | null) => h.finishEditing(id, title);
  const t = useT().terminal;
  const closeKeys = useShortcutLabel("terminalClose");
  const status = tab.exited
    ? `\n${t.exitedWithCode(tab.exitCode)}`
    : tab.status
      ? `\n${t.status[tab.status]}`
      : "";

  const commit = (value: string) => {
    const title = value.trim();
    onFinishEditing(title && title !== tab.title ? title : null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit(e.currentTarget.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onFinishEditing(null);
    }
  };
  return (
    <div
      data-tab-id={tab.sessionId}
      data-tab-index={index}
      className={`group relative flex w-[240px] min-w-[144px] max-w-[240px] flex-[0_1_240px] items-center text-body transition-colors motion-reduce:transition-none ${
        last ? "" : "border-navy-800 border-r"
      } ${dragging ? "opacity-40" : ""} ${
        selected ? "bg-navy-950 text-ice" : "text-ice/60 hover:bg-ice/[0.03] hover:text-ice"
      }`}
    >
      {dropBefore && (
        <span
          aria-hidden
          className="absolute top-1 bottom-1 -left-px z-10 w-0.5 rounded-full bg-electric-400"
        />
      )}
      {dropAfter && (
        <span
          aria-hidden
          className="absolute top-1 -right-px bottom-1 z-10 w-0.5 rounded-full bg-electric-400"
        />
      )}
      {editing ? (
        <span className="flex min-w-0 flex-1 items-center gap-2 pl-3">
          <TabIcon provider={tab.provider} dim={false} />
          <Input
            autoFocus
            aria-label={t.renameLabel}
            defaultValue={tab.title}
            maxLength={MAX_TITLE_CHARS}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={onKeyDown}
            onBlur={(e) => commit(e.currentTarget.value)}
            size="sm"
            className="flex-1"
          />
        </span>
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={selected}
          title={`${tab.label}${status}\n${tab.cwd}\n${t.dragHint}\n${t.renameHint}\n${t.groups.menuHint}`}
          data-tab-nav
          tabIndex={selected ? 0 : -1}
          onClick={onSelect}
          onPointerDown={onPointerDown}
          onContextMenu={(e) => {
            e.preventDefault();
            // Desde el teclado el evento llega sin posición: el menú va debajo de la pestaña.
            const box = e.currentTarget.getBoundingClientRect();
            const keyboard = e.clientX === 0 && e.clientY === 0;
            onMenu(keyboard ? box.left : e.clientX, keyboard ? box.bottom + 4 : e.clientY);
          }}
          onKeyDown={(e) => {
            if (!isMenuKey(e)) return;
            e.preventDefault();
            const box = e.currentTarget.getBoundingClientRect();
            onMenu(box.left, box.bottom + 4);
          }}
          onDoubleClick={onStartEditing}
          {...middleClose}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pr-1 pl-3 text-left text-inherit focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
        >
          <TabIcon provider={tab.provider} dim={!selected} />
          <span className={`truncate ${tab.exited ? "text-ice/60 italic" : ""}`}>{tab.label}</span>
          {tab.status && <StatusMark status={tab.status} label={t.status[tab.status]} />}
        </button>
      )}
      <button
        type="button"
        aria-label={t.close(tab.label)}
        title={`${t.closeHint} (${closeKeys})`}
        onClick={onClose}
        {...middleClose}
        className={`mr-2 flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-electric-400 ${
          selected ? "" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <X aria-hidden="true" strokeWidth={2.25} className="size-3" />
      </button>
      {indicator && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 ${focused ? "bg-ice" : "bg-ice/25"}`}
        />
      )}
    </div>
  );
});

/**
 * Pestaña de una terminal que se está abriendo (la shell puede tardar en arrancar): con su ícono,
 * su nombre y un indicador. No se arrastra, ni se cierra, ni cuenta para soltar otra al lado.
 */
function PendingTab({
  tab,
  last,
  selected,
  indicator,
  focused,
}: {
  tab: StripTab;
  last: boolean;
  selected: boolean;
  indicator: boolean;
  focused: boolean;
}) {
  const t = useT().terminal;
  return (
    <div
      data-pending-id={tab.sessionId}
      className={`relative flex w-[240px] min-w-[144px] max-w-[240px] flex-[0_1_240px] items-center text-body ${
        last ? "" : "border-navy-800 border-r"
      } ${selected ? "bg-navy-950 text-ice" : "text-ice/60"}`}
    >
      <span
        role="tab"
        aria-selected={selected}
        aria-busy="true"
        data-tab-nav
        tabIndex={selected ? 0 : -1}
        title={t.opening}
        className="flex h-full min-w-0 flex-1 cursor-progress items-center gap-2 pr-1 pl-3"
      >
        <TabIcon provider={tab.provider} dim={!selected} />
        <span className="truncate">{tab.label}</span>
        <LoaderCircle
          role="img"
          aria-label={t.opening}
          strokeWidth={2.25}
          className="size-[13px] flex-none animate-spin text-ice/60 motion-reduce:animate-none"
        />
      </span>
      <span aria-hidden className="mr-2 size-[18px] flex-none" />
      {indicator && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 ${focused ? "bg-ice" : "bg-ice/25"}`}
        />
      )}
    </div>
  );
}
