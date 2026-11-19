import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useState } from "react";
import { CloseIcon, PlusIcon, SearchIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import { tabColor, tabLabel } from "./tab-identity";

export type TerminalTab = {
  sessionId: string;
  title: string;
  cwd: string;
  /** Posición (1, 2, …): identifica la pestaña aunque se repita el nombre. */
  number: number;
  exited: boolean;
  exitCode: number | null;
  /** Se ve en este momento (es la activa o está en un panel de la vista dividida). */
  inView: boolean;
};

type TerminalTabsProps = {
  tabs: TerminalTab[];
  activeId: string | null;
  onSelect: (sessionId: string) => void;
  onClose: (sessionId: string) => void;
  onRename: (sessionId: string, title: string) => void;
  onNew: () => void;
  onSearch: () => void;
  /** Empieza a arrastrar una pestaña (para dividir la vista o para reordenar). */
  onTabPointerDown: (e: ReactPointerEvent, sessionId: string) => void;
  /** Pestaña que se está arrastrando. */
  draggingId: string | null;
  /** Dónde caería si se suelta en la barra (se marca con una línea). */
  dropIndex: number | null;
  explorerOpen: boolean;
  onToggleExplorer: () => void;
};

const barButton =
  "flex h-7 flex-none cursor-pointer items-center justify-center gap-1 rounded-md border-0 bg-transparent px-2 text-ice/70 transition-colors hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 disabled:pointer-events-none disabled:opacity-35 motion-reduce:transition-none";

/** Barra de pestañas de la vista Terminal: una por sesión viva del daemon. */
export function TerminalTabs({
  tabs,
  activeId,
  onSelect,
  onClose,
  onRename,
  onNew,
  onSearch,
  onTabPointerDown,
  draggingId,
  dropIndex,
  explorerOpen,
  onToggleExplorer,
}: TerminalTabsProps) {
  const messages = useT();
  const t = messages.terminal;
  const newKeys = useShortcutLabel("terminalNew");
  const searchKeys = useShortcutLabel("terminalSearch");
  const explorerKeys = useShortcutLabel("terminalExplorer");
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <div className="flex h-10 flex-none select-none items-center gap-1 border-electric-400/15 border-b bg-navy-975 px-2">
      <button
        type="button"
        aria-label={messages.explorer.toggle}
        aria-pressed={explorerOpen}
        title={`${messages.explorer.toggle} (${explorerKeys})`}
        className={`${barButton} ${explorerOpen ? "bg-navy-800 text-ice" : ""}`}
        onClick={onToggleExplorer}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 4h4.2l1.4 1.5H14V13H2z" />
        </svg>
      </button>
      <div
        data-lenz-tablist
        role="tablist"
        aria-label={t.tabs}
        className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
      >
        {tabs.map((tab, i) => (
          <Tab
            key={tab.sessionId}
            tab={tab}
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
      </div>

      <button
        type="button"
        aria-label={t.newTerminal}
        title={`${t.newTerminal} (${newKeys})`}
        className={barButton}
        disabled={!hasBackend()}
        onClick={onNew}
      >
        <PlusIcon className="size-4 stroke-[2.2]" />
      </button>

      <div className="h-full min-w-6 flex-1" />

      <button
        type="button"
        aria-label={t.search}
        title={`${t.search} (${searchKeys})`}
        className={barButton}
        onClick={onSearch}
        disabled={activeId === null}
      >
        <SearchIcon className="size-4" />
      </button>
    </div>
  );
}

type TabProps = {
  tab: TerminalTab;
  /** Se está arrastrando esta pestaña. */
  dragging: boolean;
  /** Marcar que la pestaña arrastrada caería antes / después de esta. */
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
  const color = tabColor(tab.sessionId);
  const label = tabLabel(tab.title, tab.number - 1, t.untitled);
  const status = tab.exited ? t.exitedWithCode(tab.exitCode) : t.running;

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
      className={`group relative flex h-7 min-w-0 max-w-56 flex-none items-center rounded-md border text-[12.5px] transition-colors motion-reduce:transition-none ${
        dragging
          ? "border-electric-400/60 border-dashed opacity-40"
          : selected
            ? "border-electric-400/50 bg-navy-900 text-ice"
            : tab.inView
              ? "border-navy-800 text-ice/80 hover:bg-navy-900/60 hover:text-ice"
              : "border-transparent text-ice/60 hover:bg-navy-900/60 hover:text-ice"
      }`}
    >
      {dropBefore && (
        <span aria-hidden className="absolute -left-[3px] h-6 w-0.5 rounded-full bg-electric-400" />
      )}
      {dropAfter && (
        <span
          aria-hidden
          className="absolute -right-[3px] h-6 w-0.5 rounded-full bg-electric-400"
        />
      )}
      <span
        aria-hidden
        className={`ml-1.5 flex h-4 min-w-4 flex-none items-center justify-center rounded px-0.5 font-mono font-semibold text-[10px] text-navy-975 ${color.dot}`}
      >
        {tab.number}
      </span>
      <span
        aria-hidden
        className={`ml-2 size-1.5 flex-none rounded-full ${tab.exited ? "bg-ok" : "bg-electric-400"}`}
      />
      {editing ? (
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
          className="ml-1.5 h-[22px] w-36 min-w-0 rounded bg-navy-950 px-1.5 text-ice outline-none ring-1 ring-electric-400"
        />
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={selected}
          title={`${label} · ${status}\n${tab.cwd}\n${t.dragHint}\n${t.renameHint}`}
          onClick={onSelect}
          onPointerDown={onPointerDown}
          onDoubleClick={onStartEditing}
          className="h-full min-w-0 cursor-pointer truncate border-0 bg-transparent pr-1 pl-1.5 text-inherit focus-visible:outline-2 focus-visible:outline-electric-400"
        >
          {label}
          {tab.exited && <span className="text-ice/40"> · {t.exited}</span>}
        </button>
      )}
      <button
        type="button"
        aria-label={t.close(label)}
        title={`${t.closeHint} (${closeKeys})`}
        onClick={onClose}
        className="flex h-full w-6 flex-none cursor-pointer items-center justify-center rounded-r-md border-0 bg-transparent text-ice/40 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
      >
        <CloseIcon className="size-3" />
      </button>
    </div>
  );
}
