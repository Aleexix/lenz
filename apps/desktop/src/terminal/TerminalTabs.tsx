import {
  type KeyboardEvent,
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
import { CloseIcon, PlusIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec } from "@/lib/ipc";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import type { SidebarView } from "@/stores/explorer-store";
import type { TabStatus } from "./tab-status";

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
      className={`flex w-9 flex-none cursor-pointer items-center justify-center border-0 bg-transparent hover:bg-ice/[0.06] hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "text-electric-400" : "text-ice/60"}`}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}

const actionButton =
  "flex h-6 flex-none cursor-pointer items-center justify-center gap-0.5 rounded-[5px] border-0 bg-transparent px-1 text-ice/60 transition-colors hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 disabled:pointer-events-none disabled:opacity-35 motion-reduce:transition-none";

/**
 * Pestañas de un panel de la vista Terminal, al estilo de Orca: se reparten el ancho (entre 144
 * y 240 px) y, cuando no caben, se desplazan con las flechas de los costados.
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
  const [overflow, setOverflow] = useState({ start: false, end: false });

  // Flechas solo cuando hay pestañas fuera de la vista, de ese lado.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tabs` cambia el ancho del contenido.
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const next = { start: el.scrollLeft > 1, end: el.scrollLeft < max - 1 };
      setOverflow((o) => (o.start === next.start && o.end === next.end ? o : next));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [tabs.length]);

  // La pestaña activa siempre a la vista.
  useEffect(() => {
    if (!activeId) return;
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${activeId}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId]);

  const scroll = (direction: 1 | -1) => {
    const el = stripRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: direction * Math.max(120, el.clientWidth * 0.75),
      behavior: reduce ? "auto" : "smooth",
    });
  };

  const single = tabs.length === 1;

  return (
    <div className="flex h-[34px] select-none items-stretch border-navy-800 border-b bg-navy-975">
      {sidebar && (
        <div className="flex flex-none border-navy-800 border-r">
          <SidebarButton
            label={`${t.showExplorer} (${explorerKeys})`}
            on={sidebar.view === "files"}
            onClick={() => sidebar.onShow("files")}
          >
            <path d="M1.5 4h4.5l1.5 1.5h7v7.5h-13z" />
          </SidebarButton>
          <SidebarButton
            label={messages.git.show}
            on={sidebar.view === "git"}
            onClick={() => sidebar.onShow("git")}
          >
            <circle cx="4.5" cy="3.5" r="1.6" />
            <circle cx="4.5" cy="12.5" r="1.6" />
            <circle cx="11.5" cy="5.5" r="1.6" />
            <path d="M4.5 5.1v5.8M11.5 7.1c0 2.6-2.4 2.9-5.6 4.4" />
          </SidebarButton>
        </div>
      )}

      {overflow.start && (
        <ScrollButton label={t.scrollBack} onClick={() => scroll(-1)} side="start" />
      )}
      <div
        ref={stripRef}
        data-lenz-tablist={groupId}
        role="tablist"
        aria-label={t.tabs}
        className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab, i) => (
          <Tab
            key={tab.sessionId}
            tab={tab}
            last={i === tabs.length - 1}
            indicator={tab.sessionId === activeId && !single}
            focused={focused}
            dragging={tab.sessionId === draggingId}
            dropBefore={dropIndex === i}
            dropAfter={dropIndex === tabs.length && i === tabs.length - 1}
            selected={tab.sessionId === activeId}
            editing={tab.sessionId === editingId}
            onSelect={() => onSelect(tab.sessionId)}
            onClose={() => onClose(tab.sessionId)}
            onPointerDown={(e) => onTabPointerDown(e, tab.sessionId)}
            onStartEditing={() => setEditingId(tab.sessionId)}
            onFinishEditing={(title) => {
              setEditingId(null);
              if (title !== null) onRename(tab.sessionId, title);
            }}
          />
        ))}
        {/* Lo que queda de la barra también recibe una pestaña soltada al final. */}
        <div className="min-w-4 flex-1" />
      </div>
      {overflow.end && <ScrollButton label={t.scrollMore} onClick={() => scroll(1)} side="end" />}

      <div className="flex flex-none items-center gap-0.5 border-navy-800 border-l px-1.5">
        <NewTerminalMenu onNew={onNew} />
        <button
          type="button"
          aria-label={t.splitRight}
          title={t.splitRight}
          className={actionButton}
          disabled={!hasBackend()}
          onClick={onSplitRight}
        >
          <SplitGlyph dir="row" />
        </button>
        <button
          type="button"
          aria-label={t.splitDown}
          title={t.splitDown}
          className={actionButton}
          disabled={!hasBackend()}
          onClick={onSplitDown}
        >
          <SplitGlyph dir="col" />
        </button>
        {onMerge && (
          <button
            type="button"
            aria-label={t.merge}
            title={t.merge}
            className={actionButton}
            onClick={onMerge}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

const STATUS_COLOR: Record<Exclude<TabStatus, "working">, string> = {
  needsInput: "bg-electric-400",
  done: "bg-ok",
  failed: "bg-err",
};

/** Junto al nombre: el cargando amarillo mientras trabaja; si no, un círculo de color. */
function StatusMark({ status, label }: { status: TabStatus; label: string }) {
  if (status === "working") {
    return (
      <svg
        role="img"
        aria-label={label}
        viewBox="0 0 16 16"
        className="size-3 flex-none animate-spin text-warn motion-reduce:animate-none"
      >
        <circle
          cx="8"
          cy="8"
          r="6"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="2"
        />
        <path
          d="M8 2a6 6 0 0 1 6 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      className={`size-2 flex-none rounded-full ${STATUS_COLOR[status]}`}
    />
  );
}

/** Ícono de una pestaña: el logo del agente, o el de una shell. */
export function TabIcon({ provider, dim }: { provider: string | null; dim: boolean }) {
  if (provider) {
    return <ProviderLogo provider={provider} size={13} className={dim ? "opacity-60" : ""} />;
  }
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${dim ? "text-ice/45" : "text-electric-400"}`}
    >
      <path d="M4 6l3.5 3L4 12M10 13.5h6" />
    </svg>
  );
}

function SplitGlyph({ dir }: { dir: "row" | "col" }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
    >
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <path d={dir === "row" ? "M8 2.5v11" : "M1.5 8h13"} />
    </svg>
  );
}

function ScrollButton({
  label,
  onClick,
  side,
}: {
  label: string;
  onClick: () => void;
  side: "start" | "end";
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex w-6 flex-none cursor-pointer items-center justify-center border-0 border-navy-800 bg-navy-975 text-ice/60 hover:bg-ice/[0.06] hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 ${side === "start" ? "border-r" : "border-l"}`}
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={side === "start" ? "M6.5 2L3.5 5l3 3" : "M3.5 2l3 3-3 3"} />
      </svg>
    </button>
  );
}

/** "+ ▾": una shell o uno de los agentes instalados (Ajustes > Proveedores). */
function NewTerminalMenu({ onNew }: { onNew: (launch?: LaunchSpec, provider?: string) => void }) {
  const t = useT().terminal;
  const newKeys = useShortcutLabel("terminalNew");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const agents = useInstalledAgents(open);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
        <PlusIcon className="size-3.5 stroke-[2.2]" />
        <svg
          width="9"
          height="9"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.5 4l2.5 2.5L7.5 4" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.newMenu}
          className="absolute top-[calc(100%+6px)] right-0 z-40 flex w-64 flex-col rounded-xl border border-electric-400/30 bg-navy-900 p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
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
            <p className="m-0 mx-2 mb-1.5 text-[11px] text-ice/55">{t.noAgents}</p>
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
    <h5 className="mx-2 mt-1.5 mb-1 font-medium font-mono text-[10px] text-ice/50 uppercase tracking-[0.08em]">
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
        <span className="block truncate text-[11px] text-ice/55">{detail}</span>
      </span>
      {keys && <kbd className="font-mono text-[10px] text-ice/45">{keys}</kbd>}
    </button>
  );
}

type TabProps = {
  tab: StripTab;
  last: boolean;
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
  onStartEditing: () => void;
  /** `null` = se canceló o el nombre no cambió. */
  onFinishEditing: (title: string | null) => void;
};

/** Igual que `MAX_TITLE_CHARS` en `crates/lenz-daemon/src/session.rs`. */
const MAX_TITLE_CHARS = 60;

function Tab({
  tab,
  last,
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
      className={`group relative flex w-[240px] min-w-[144px] max-w-[240px] flex-[0_1_240px] items-center text-[12.5px] transition-colors motion-reduce:transition-none ${
        last ? "" : "border-navy-800 border-r"
      } ${dragging ? "opacity-40" : ""} ${
        selected ? "bg-navy-900/70 text-ice" : "text-ice/60 hover:bg-ice/[0.03] hover:text-ice"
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
            className="h-[22px] min-w-0 flex-1 rounded bg-navy-950 px-1.5 text-ice outline-none ring-1 ring-electric-400"
          />
        </span>
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={selected}
          title={`${tab.label}${status}\n${tab.cwd}\n${t.dragHint}\n${t.renameHint}`}
          onClick={onSelect}
          onPointerDown={onPointerDown}
          onDoubleClick={onStartEditing}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pr-1 pl-3 text-left text-inherit focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
        >
          <TabIcon provider={tab.provider} dim={!selected} />
          <span className={`truncate ${tab.exited ? "text-ice/40" : ""}`}>{tab.label}</span>
          {tab.status && <StatusMark status={tab.status} label={t.status[tab.status]} />}
        </button>
      )}
      <button
        type="button"
        aria-label={t.close(tab.label)}
        title={`${t.closeHint} (${closeKeys})`}
        onClick={onClose}
        className={`mr-2 flex size-[18px] flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/55 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-electric-400 ${
          selected ? "" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <CloseIcon className="size-2.5" />
      </button>
      {indicator && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 ${focused ? "bg-electric-400" : "bg-ice/25"}`}
        />
      )}
    </div>
  );
}
