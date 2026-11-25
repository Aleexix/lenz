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
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec } from "@/lib/ipc";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import type { SidebarView } from "@/stores/explorer-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { TAB_COLORS, type TabCluster, type TabColor } from "./tab-groups";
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
};

type TerminalTabsProps = {
  groupId: string;
  tabs: StripTab[];
  activeId: string | null;
  /** El panel tiene el foco: su pestaña activa lleva la línea azul. */
  focused: boolean;
  onSelect: (sessionId: string) => void;
  onClose: (sessionId: string) => void;
  onRename: (sessionId: string, title: string) => void;
  /** Abre una terminal en este panel: la shell, o el agente de `launch`. */
  onNew: (launch?: LaunchSpec, provider?: string) => void;
  onSplitRight: () => void;
  onSplitDown: () => void;
  /** Une este panel con el vecino; `null` si no hay vista dividida. */
  onMerge: (() => void) | null;
  /**
   * Botones del explorador y de git (solo en el panel de arriba a la izquierda): `view` es lo que
   * muestra la barra lateral, o `null` si está cerrada.
   */
  sidebar: { view: SidebarView | null; onShow: (view: SidebarView) => void } | null;
  /** Empieza a arrastrar una pestaña (a otro panel, a un borde para dividir, o para reordenar). */
  onTabPointerDown: (e: ReactPointerEvent, sessionId: string) => void;
  draggingId: string | null;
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
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={`my-[5px] grid w-[30px] flex-none cursor-pointer place-items-center rounded-md border-0 transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "bg-navy-800 text-ice" : "bg-transparent text-ice/60 hover:bg-ice/[0.06] hover:text-ice"}`}
    >
      {children}
    </button>
  );
}

const actionButton =
  "flex h-6 min-w-6 flex-none cursor-pointer items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-1 text-ice/60 transition-[background-color,color,scale] duration-150 ease-out hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35 motion-reduce:transition-none";

/** Tamaño de los íconos de la barra (Lucide, trazo 2). */
const glyph = "size-[15px]";

/**
 * Pestañas de un panel de la vista Terminal: se reparten el ancho (entre 144 y 240 px) y, cuando no
 * caben, se desplazan con la rueda del mouse; un degradado avisa de qué lado hay más y "⌄ +N" abre
 * la lista completa.
 */
export function TerminalTabs({
  groupId,
  tabs,
  activeId,
  focused,
  onSelect,
  onClose,
  onRename,
  onNew,
  onSplitRight,
  onSplitDown,
  onMerge,
  sidebar,
  onTabPointerDown,
  draggingId,
  dropIndex,
}: TerminalTabsProps) {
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
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${activeId}"]`);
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

  /** Contraído: solo la etiqueta (y la activa, si no hubo otra a la que pasar). */
  const shownOf = (seg: Extract<Segment, { kind: "cluster" }>) =>
    seg.tabs.filter(({ tab }) => !seg.cluster.collapsed || tab.sessionId === activeId);
  const lastSeg = segments[segments.length - 1];
  const lastShown =
    lastSeg?.kind === "tab" ? lastSeg.index : lastSeg ? shownOf(lastSeg).at(-1)?.index : undefined;

  const renderTab = (tab: StripTab, index: number) => (
    <Tab
      key={tab.sessionId}
      tab={tab}
      index={index}
      last={index === lastShown}
      indicator={tab.sessionId === activeId && !single}
      focused={focused}
      dragging={tab.sessionId === draggingId}
      dropBefore={dropIndex === index}
      dropAfter={dropIndex === tabs.length && index === lastShown}
      selected={tab.sessionId === activeId}
      editing={tab.sessionId === editingId}
      onSelect={() => onSelect(tab.sessionId)}
      onClose={() => onClose(tab.sessionId)}
      onPointerDown={(e) => onTabPointerDown(e, tab.sessionId)}
      onContextMenu={(e) => {
        e.preventDefault();
        setPopup({ kind: "tab", sessionId: tab.sessionId, x: e.clientX, y: e.clientY });
      }}
      onStartEditing={() => setEditingId(tab.sessionId)}
      onFinishEditing={(title) => {
        setEditingId(null);
        if (title !== null) onRename(tab.sessionId, title);
      }}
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
        <button
          type="button"
          aria-label={t.splitRight}
          title={t.splitRight}
          className={actionButton}
          disabled={!hasBackend()}
          onClick={onSplitRight}
        >
          <Columns2 aria-hidden="true" className={glyph} />
        </button>
        <button
          type="button"
          aria-label={t.splitDown}
          title={t.splitDown}
          className={actionButton}
          disabled={!hasBackend()}
          onClick={onSplitDown}
        >
          <Rows2 aria-hidden="true" className={glyph} />
        </button>
        {onMerge && (
          <button
            type="button"
            aria-label={t.merge}
            title={t.merge}
            className={actionButton}
            onClick={onMerge}
          >
            <Minimize2 aria-hidden="true" className={glyph} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Junto al nombre, el estado del agente con su propia forma (se entiende sin ver el color): girando
 * mientras trabaja, "!" si te necesita, check si terminó, ✕ si falló.
 */
function StatusMark({ status, label }: { status: TabStatus; label: string }) {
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
        <span className="font-mono text-[11px] tabular-nums">+{hidden}</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.tabs}
          className="lenz-pop absolute top-[calc(100%+6px)] right-0 z-40 flex max-h-[360px] w-64 origin-top-right flex-col overflow-y-auto overscroll-contain rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
        >
          <MenuHeading>{t.tabsCount(tabs.length)}</MenuHeading>
          {tabs.map((tab) => (
            <button
              key={tab.sessionId}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelect(tab.sessionId);
              }}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border-0 px-2 py-1.5 text-left text-[12.5px] text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none ${tab.sessionId === activeId ? "bg-navy-800" : "bg-transparent"}`}
            >
              <TabIcon provider={tab.provider} dim={false} />
              <span className="min-w-0 flex-1 truncate">{tab.label}</span>
              {tab.status && <StatusMark status={tab.status} label={t.status[tab.status]} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Cierra un menú al hacer clic fuera o con Escape. */
function useDismiss(open: boolean, rootRef: { current: HTMLElement | null }, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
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
          className="lenz-pop absolute top-[calc(100%+6px)] left-0 z-40 flex w-64 origin-top-left flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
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
            <p className="m-0 mx-2 mb-1.5 text-[11px] text-ice/60">{t.noAgents}</p>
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
    <h5 className="mx-2 mt-1.5 mb-1 font-medium font-mono text-[11px] text-ice/60 uppercase tracking-[0.06em]">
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
      className="flex cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-[12.5px] text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none"
    >
      <span className="grid size-[22px] flex-none place-items-center rounded-md bg-navy-800">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label}</span>
        <span className="block truncate text-[11px] text-ice/60">{detail}</span>
      </span>
      {keys && <kbd className="font-mono text-[11px] text-ice/60">{keys}</kbd>}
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
  onToggle,
  onEdit,
}: {
  cluster: TabCluster;
  count: number;
  onToggle: () => void;
  onEdit: (x: number, y: number) => void;
}) {
  const t = useT().terminal.groups;
  const name = cluster.name.trim();
  const edit = (e: ReactMouseEvent<HTMLButtonElement>) => {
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
      onClick={onToggle}
      onContextMenu={edit}
      onDoubleClick={edit}
      className="mx-1 my-auto flex h-[22px] max-w-40 flex-none cursor-pointer items-center gap-1 rounded-lg border-0 bg-[var(--tg)] px-2 font-semibold text-[#0b0c0e] text-[12px] transition-[filter,scale] duration-150 ease-out hover:brightness-110 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-1 active:scale-[0.96] motion-reduce:transition-none"
    >
      {name ? <span className="truncate">{name}</span> : <span className="size-2 rounded-full" />}
      {cluster.collapsed && (
        <span className="rounded-md bg-black/15 px-1 font-mono text-[10.5px] tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}

const menuItem =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-[12.5px] text-ice hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none";
const menuPanel =
  "lenz-pop fixed z-50 flex flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]";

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
  const members = () => {
    const s = store();
    return Object.values(s.groups).flatMap((g) =>
      g.tabs.filter((id) => s.clusterOf[id] === clusterId),
    );
  };
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t.editor}
      className={`${menuPanel} w-64 origin-top-left gap-2 p-2.5`}
      style={popupStyle(x, y, 256)}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: el editor se abre para escribir el nombre del grupo.
        autoFocus
        type="text"
        aria-label={t.name}
        placeholder={t.name}
        defaultValue={cluster.name}
        maxLength={40}
        onChange={(e) => store().updateCluster(clusterId, { name: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") onClose();
        }}
        className="h-8 rounded-lg border border-navy-800 bg-navy-950 px-2.5 text-[13px] text-ice outline-none placeholder:text-ice/60 focus:border-electric-400"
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
            const ids = members();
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
  onSelect: () => void;
  onClose: () => void;
  onPointerDown: (e: ReactPointerEvent) => void;
  /** Clic derecho: el menú con los grupos de pestañas. */
  onContextMenu: (e: ReactMouseEvent) => void;
  onStartEditing: () => void;
  /** `null` = se canceló o el nombre no cambió. */
  onFinishEditing: (title: string | null) => void;
};

/** Igual que `MAX_TITLE_CHARS` en `crates/lenz-daemon/src/session.rs`. */
const MAX_TITLE_CHARS = 60;

function Tab({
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
  onSelect,
  onClose,
  onPointerDown,
  onContextMenu,
  onStartEditing,
  onFinishEditing,
}: TabProps) {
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
      className={`group relative flex w-[240px] min-w-[144px] max-w-[240px] flex-[0_1_240px] items-center text-[12.5px] transition-colors motion-reduce:transition-none ${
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
          <input
            // biome-ignore lint/a11y/noAutofocus: el usuario acaba de pedir renombrar esta pestaña.
            autoFocus
            type="text"
            aria-label={t.renameLabel}
            defaultValue={tab.title}
            maxLength={MAX_TITLE_CHARS}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={onKeyDown}
            onBlur={(e) => commit(e.currentTarget.value)}
            className="h-[22px] min-w-0 flex-1 rounded-[4px] bg-navy-950 px-1.5 text-ice outline-none ring-1 ring-electric-400"
          />
        </span>
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={selected}
          title={`${tab.label}${status}\n${tab.cwd}\n${t.dragHint}\n${t.renameHint}\n${t.groups.menuHint}`}
          onClick={onSelect}
          onPointerDown={onPointerDown}
          onContextMenu={onContextMenu}
          onDoubleClick={onStartEditing}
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
}
