import { useEffect, useMemo, useState } from "react";
import type { AgentProfile } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { launchWork, Modal, WorkDialog } from "@/board/BoardScreen";
import type { BoardCard } from "@/board/board-model";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { tagColor } from "@/canvas/task-meta";
import { IconButton } from "@/components/ui/IconButton";
import {
  AutoIcon,
  BoardIcon,
  CanvasIcon,
  CloseIcon,
  LockIcon,
  PlayIcon,
  RefreshIcon,
} from "@/components/ui/icons";
import { Toast } from "@/components/ui/Toast";
import { useT } from "@/i18n/i18n";
import type { DpaTicket } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { type BoardSource, useDpaPolling, useDpaStore } from "@/stores/dpa-store";
import { useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  ageDays,
  columnIdOf,
  type DpaColumn,
  dpaColumns,
  errorText,
  filterColumns,
} from "./dpa-model";
import { dpaTaskOf, ensureDpaTask } from "./dpa-task";

/** La fuente DATA&DPA se ofrece en el Tablero si está prendida en Ajustes y hay token. */
export function useDpaAvailable(): boolean {
  return useSettingsStore((s) => s.settings.dpaOnBoard && !!s.settings.dpaToken);
}

/** Selector de fuente del Tablero: las tareas del lienzo o los tickets de DATA&DPA. */
export function BoardSourceSwitch() {
  const t = useT();
  const m = t.board.dpa;
  const source = useDpaStore((s) => s.source);
  const setSource = useDpaStore((s) => s.setSource);
  const options: { value: BoardSource; label: string }[] = [
    { value: "tasks", label: m.tasks },
    { value: "dpa", label: m.source },
  ];
  return (
    <fieldset className="m-0 flex rounded-lg border-0 bg-navy-975 p-[3px] shadow-[inset_0_0_0_1px_var(--color-navy-800)]">
      <legend className="sr-only">{m.sources}</legend>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={source === o.value}
          onClick={() => setSource(o.value)}
          className={`flex h-6 cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 font-medium text-small transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${source === o.value ? "bg-navy-800 text-ice" : "bg-transparent text-ice/60 hover:text-ice"}`}
        >
          {o.value === "dpa" && <RobotGlyph />}
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** El robot de DATA&DPA, chico, para el selector. */
function RobotGlyph({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 4v4M2 13v3M22 13v3M10 17h4" />
      <circle cx="12" cy="3.5" r="1" />
      <circle cx="9" cy="13" r="1.1" />
      <circle cx="15" cy="13" r="1.1" />
    </svg>
  );
}

/** "hace 3 min": se vuelve a calcular cada medio minuto. */
function useUpdatedLabel(updatedAt: number | null): string | null {
  const t = useT();
  const m = t.board.dpa;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!updatedAt) return null;
  const minutes = Math.floor((Math.max(now, updatedAt) - updatedAt) / 60_000);
  return m.updated(minutes < 1 ? m.justNow : m.minutesAgo(minutes));
}

/**
 * El Tablero con los tickets de DATA&DPA: una columna por estado de BCM. Solo lectura: las
 * tarjetas no se arrastran; al hacer clic se abre su detalle.
 */
export function DpaBoard() {
  const t = useT();
  const m = t.board.dpa;
  const token = useSettingsStore((s) => s.settings.dpaToken);
  const { tickets, error, loading, updatedAt, refresh } = useDpaStore();
  useDpaPolling(true);
  const allColumns = useMemo(() => dpaColumns(tickets), [tickets]);
  /** Lo que se busca en los tickets (resumen, cliente o código). */
  const [query, setQuery] = useState("");
  const columns = useMemo(() => filterColumns(allColumns, query), [allColumns, query]);
  const searching = query.trim() !== "";
  const shown = columns.reduce((n, c) => n + c.tickets.length, 0);
  const boardColumns = useSettingsStore((s) => s.settings.boardColumns);
  const installed = useInstalledAgents(true);
  /** La tarea del ticket que se le está pasando a un agente (el diálogo abierto). */
  const [working, setWorking] = useState<BoardCard | null>(null);
  /** El ticket cuyo detalle está abierto (por su código: sobrevive a las actualizaciones). */
  const [detail, setDetail] = useState<string | null>(null);
  const detailTicket = detail ? tickets.find((x) => x.code === detail) : undefined;

  /** Con qué agente se trabaja un ticket: el de su tarea, si ya tiene; si no, el principal. */
  const agentFor = (ticket: DpaTicket): AgentProfile | undefined => {
    const agent = dpaTaskOf(ticket.code)?.data.agent;
    return installed.find((p) => p.id === agent) ?? installed[0];
  };
  const actions: CardActions = {
    onSelect: (ticket) => setDetail(ticket.code),
    agent: agentFor,
    workLabel: (ticket) => {
      const agent = agentFor(ticket);
      return agent ? t.board.workWith(agent.name) : t.board.noAgent;
    },
    canWork: installed.length > 0,
    onWork: async (ticket) => {
      const card = await ensureDpaTask(ticket);
      if (card) setWorking(card);
    },
    onOpen: async (ticket) => {
      const card = await ensureDpaTask(ticket);
      if (!card) return;
      if (card.data.onCanvas === false)
        useCanvasStore.getState().patchData(card.id, "task", { onCanvas: undefined });
      useWorkspaceStore.getState().setView("canvas");
      useCanvasStore.getState().reveal(card.id);
    },
  };
  const workingAgent = working
    ? (installed.find((p) => p.id === working.data.agent) ?? installed[0])
    : undefined;
  const updated = useUpdatedLabel(updatedAt);
  const now = Date.now();

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <header className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-navy-800 border-b px-4 py-2.5">
        <div className="flex items-center gap-2">
          <BoardIcon className="size-4 text-ice/60" />
          <h1 className="m-0 font-semibold text-[14px]">{t.board.title}</h1>
          <span className="font-mono text-caption text-ice/50 tabular-nums">
            {searching ? m.shown(shown, tickets.length) : m.count(tickets.length)}
          </span>
        </div>
        <BoardSourceSwitch />
        {tickets.length > 0 && (
          <input
            type="search"
            value={query}
            placeholder={m.search}
            aria-label={m.search}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            className="h-7 w-56 rounded-md border border-navy-800 bg-navy-975 px-2.5 text-small text-ice outline-none placeholder:text-ice/40 focus-visible:border-electric-400"
          />
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span
            title={m.autoHint}
            className="inline-flex h-6 items-center gap-1.5 rounded-md bg-electric-400/10 px-2 text-caption text-electric-400"
          >
            <AutoIcon className="size-3" />
            {m.auto}
          </span>
          {updated && <span className="text-small text-ice/60">{updated}</span>}
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh(token)}
            className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-navy-800 px-2.5 text-small text-ice/75 transition-[color,border-color,transform] duration-150 hover:border-ice/25 hover:text-ice active:scale-[0.96] disabled:cursor-default disabled:opacity-60 motion-reduce:transition-none"
          >
            <RefreshIcon
              className={`size-3.5 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
            />
            {loading ? m.refreshing : m.refresh}
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-err/30 border-b bg-err/8 px-4 py-2 text-small text-err"
        >
          <span className="font-medium">{m.failed}</span>
          <span className="text-ice/75">{errorText(error, t.settings.dpa.errors)}</span>
          <button
            type="button"
            onClick={() => useSettingsDialog.getState().show("dpa")}
            className="ml-auto cursor-pointer rounded-md px-2 py-1 text-electric-400 hover:bg-navy-800"
          >
            {m.setup}
          </button>
        </div>
      )}

      {!updatedAt && loading ? (
        <p className="m-0 flex flex-1 items-center justify-center text-body text-ice/60">
          {m.loading}
        </p>
      ) : (
        <div className="lenz-scroll min-h-0 flex-1 overflow-auto">
          <div
            className="grid min-w-full gap-3 p-4"
            style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(220px, 1fr))` }}
          >
            {columns.map((column) => (
              <Column key={column.id} column={column} now={now} actions={actions} />
            ))}
          </div>
          {searching && tickets.length > 0 && shown === 0 && (
            <p className="m-0 px-4 pb-6 text-center text-body text-ice/60">{m.noMatch}</p>
          )}
          {updatedAt && tickets.length === 0 && (
            <p className="m-0 px-4 pb-6 text-center text-body text-ice/60">{m.empty}</p>
          )}
        </div>
      )}
      {detailTicket && (
        <TicketDialog
          ticket={detailTicket}
          now={now}
          actions={actions}
          onClose={() => setDetail(null)}
        />
      )}
      {working && workingAgent && (
        <WorkDialog
          card={working}
          agents={installed}
          initial={workingAgent}
          onClose={() => setWorking(null)}
          onLaunch={(choice) => {
            launchWork(working, choice, boardColumns);
            setWorking(null);
          }}
        />
      )}
      <Toast />
    </div>
  );
}

/** Lo que se puede hacer con un ticket: pasarlo a un agente o verlo en el lienzo, como una tarea. */
type CardActions = {
  onSelect: (ticket: DpaTicket) => void;
  agent: (ticket: DpaTicket) => AgentProfile | undefined;
  workLabel: (ticket: DpaTicket) => string;
  canWork: boolean;
  onWork: (ticket: DpaTicket) => Promise<void>;
  onOpen: (ticket: DpaTicket) => Promise<void>;
};

function Column({
  column,
  now,
  actions,
}: {
  column: DpaColumn;
  now: number;
  actions: CardActions;
}) {
  const t = useT();
  const m = t.board.dpa;
  const color = tagColor(column.id);
  const name = column.name || m.noStatus;
  return (
    <section
      aria-label={name}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-navy-800/70 bg-navy-975/60 p-2.5"
    >
      <div className="flex flex-col gap-0.5 px-1 pt-0.5 pb-1.5">
        <div className="flex items-center gap-2">
          <span className="size-2 flex-none rounded-full" style={{ background: color }} />
          <h2 className="m-0 truncate font-semibold text-body">{name}</h2>
          <span className="font-mono text-caption text-ice/50 tabular-nums">
            {column.tickets.length}
          </span>
        </div>
      </div>
      {column.tickets.length === 0 ? (
        <p className="m-0 px-1 pb-1 text-caption text-ice/40">{m.emptyColumn}</p>
      ) : (
        column.tickets.map((ticket) => (
          <Card key={ticket.code} ticket={ticket} now={now} actions={actions} />
        ))
      )}
    </section>
  );
}

function Card({ ticket, now, actions }: { ticket: DpaTicket; now: number; actions: CardActions }) {
  const t = useT();
  const m = t.board.dpa;
  const days = ageDays(ticket, now);
  const summary = ticket.summary || m.noSummary;
  return (
    <article className="group relative flex flex-col rounded-lg border border-navy-800 bg-navy-900 px-2.5 py-2 transition-[border-color,box-shadow] duration-150 focus-within:border-ice/20 hover:border-ice/20 hover:shadow-raised motion-reduce:transition-none">
      {/* El título es el botón que abre el detalle; su área cubre toda la tarjeta. */}
      <button
        type="button"
        title={summary}
        aria-label={m.openDetail(summary)}
        onClick={() => actions.onSelect(ticket)}
        className="m-0 line-clamp-2 cursor-pointer break-words border-0 bg-transparent p-0 text-left text-ice/90 text-small leading-snug after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-electric-400"
      >
        {summary}
      </button>
      {(ticket.client || days !== null) && (
        <div className="mt-2 flex min-w-0 items-center gap-1.5">
          {ticket.client && (
            <span className="min-w-0 truncate rounded bg-ice/7 px-1.5 py-px text-micro text-ice/70">
              {ticket.client}
            </span>
          )}
          {days !== null && (
            <span className="ml-auto flex-none text-micro text-ice/55">{m.days(days)}</span>
          )}
        </div>
      )}
      {/* Acciones: se abren debajo al pasar el mouse (o con el teclado), sin tapar el texto. */}
      <div className="relative z-10 grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-focus-within:grid-rows-[1fr] group-hover:grid-rows-[1fr] motion-reduce:transition-none">
        <div className="min-h-0 overflow-hidden">
          <div className="pt-2 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
            <TicketActions ticket={ticket} actions={actions} compact />
          </div>
        </div>
      </div>
    </article>
  );
}

/** Pasar el ticket a un agente (principal) y verlo en el lienzo. */
function TicketActions({
  ticket,
  actions,
  compact = false,
  onDone,
}: {
  ticket: DpaTicket;
  actions: CardActions;
  /** En la tarjeta: botones chicos, "Trabajar" a secas. En el detalle: con el agente. */
  compact?: boolean;
  /** Se llama antes de actuar (p. ej. para cerrar el detalle). */
  onDone?: () => void;
}) {
  const t = useT();
  const m = t.board.dpa;
  const agent = actions.agent(ticket);
  const height = compact ? "h-7 px-2 text-small" : "h-9 px-3.5 text-body";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        title={actions.workLabel(ticket)}
        disabled={!actions.canWork}
        onClick={() => {
          onDone?.();
          void actions.onWork(ticket);
        }}
        className={`flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-40 motion-reduce:transition-none ${height} ${compact ? "bg-electric-400/12 text-electric-400 hover:bg-electric-400/22 hover:text-ice" : "bg-electric-600 text-white hover:bg-electric-400"}`}
      >
        {agent ? (
          <ProviderLogo provider={agent.provider} size={compact ? 12 : 14} />
        ) : (
          <PlayIcon className="size-3" />
        )}
        <span className="truncate">{compact ? m.work : actions.workLabel(ticket)}</span>
      </button>
      <button
        type="button"
        title={t.board.openInCanvas}
        onClick={() => {
          onDone?.();
          void actions.onOpen(ticket);
        }}
        className={`flex flex-none cursor-pointer items-center gap-1.5 rounded-md border border-navy-800 text-ice/70 transition-[border-color,color,background-color,transform] duration-150 hover:border-ice/25 hover:bg-navy-800 hover:text-ice active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 motion-reduce:transition-none ${height}`}
      >
        <CanvasIcon className="size-3.5" />
        {compact ? m.canvas : t.board.openInCanvas}
      </button>
    </div>
  );
}

/**
 * Detalle de un ticket, en el centro: el estado, el título completo, la descripción de BCM y las
 * mismas acciones de la tarjeta. Esc o un clic afuera lo cierran.
 */
function TicketDialog({
  ticket,
  now,
  actions,
  onClose,
}: {
  ticket: DpaTicket;
  now: number;
  actions: CardActions;
  onClose: () => void;
}) {
  const t = useT();
  const m = t.board.dpa;
  const days = ageDays(ticket, now);
  const summary = ticket.summary || m.noSummary;
  const status = ticket.status.trim() || m.noStatus;
  return (
    <Modal label={summary} onClose={onClose} width={600}>
      <div className="flex items-center gap-2 px-5 pt-4">
        <span className="inline-flex items-center gap-1.5 text-caption text-ice/65">
          <span
            className="size-1.5 rounded-full"
            style={{ background: tagColor(columnIdOf(ticket.status)) }}
          />
          {status}
        </span>
        <IconButton label={m.close} onClick={onClose} className="ml-auto -mr-1.5">
          <CloseIcon className="size-3.5" />
        </IconButton>
      </div>

      <div className="flex flex-col gap-4 px-5 pt-2 pb-4">
        <div className="flex flex-col gap-2">
          <h2 className="m-0 break-words font-semibold text-[17px] text-ice leading-snug tracking-[-0.01em]">
            {summary}
          </h2>
          {(ticket.client || days !== null) && (
            <div className="flex flex-wrap items-center gap-2 text-small text-ice/60">
              {ticket.client && (
                <span className="rounded bg-ice/7 px-1.5 py-px text-ice/75">{ticket.client}</span>
              )}
              {days !== null && <span>{m.days(days)}</span>}
            </div>
          )}
        </div>
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 font-medium text-caption text-ice/60 uppercase tracking-[0.06em]">
            {m.detail}
          </h3>
          <div className="lenz-scroll max-h-[42vh] overflow-auto rounded-lg border border-navy-800 bg-navy-975 px-3.5 py-3">
            {ticket.detail ? (
              <p className="m-0 whitespace-pre-wrap break-words text-body text-ice/85 leading-relaxed">
                {ticket.detail}
              </p>
            ) : (
              <p className="m-0 text-body text-ice/50">{m.noDetail}</p>
            )}
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-navy-800 border-t px-5 py-3.5">
        <span className="inline-flex items-center gap-1.5 text-caption text-ice/55">
          <LockIcon className="size-3" />
          {m.readOnly}
        </span>
        <div className="ml-auto min-w-[280px] flex-1">
          <TicketActions ticket={ticket} actions={actions} onDone={onClose} />
        </div>
      </div>
    </Modal>
  );
}
