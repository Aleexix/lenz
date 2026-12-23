import {
  createContext,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { type AgentProfile, launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { shownOnCanvas } from "@/canvas/panels/task-list";
import { PRIORITY, PRIORITY_ORDER, tagColor } from "@/canvas/task-meta";
import type { TaskPriority } from "@/canvas/types";
import { modelLabel } from "@/chat/chat-model";
import { Dropdown, DropdownChevron } from "@/components/ui/Dropdown";
import { BoardIcon, CanvasIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { Toast } from "@/components/ui/Toast";
import { BoardSourceSwitch, DpaBoard, useDpaAvailable } from "@/dpa/DpaBoard";
import { t, useT } from "@/i18n/i18n";
import type { AccountLimits, AgentState } from "@/lib/ipc";
import {
  BOARD_ICONS,
  type BoardColumn,
  type BoardIconId,
  defaultColumnIcon,
  doneColumnIds,
  labColumnIds,
  MAX_BOARD_COLUMNS,
  MAX_COLUMN_NAME,
} from "@/settings/persistence";
import { freePosition, useCanvasStore, visibleOrigin } from "@/stores/canvas-store";
import { useDpaStore } from "@/stores/dpa-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { showToast } from "@/stores/toast-store";
import { useUsagePolling, useUsageStore } from "@/stores/usage-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  accountEnv,
  type BoardCard,
  type BoardFilter,
  type BoardLane,
  CLAUDE_MODELS,
  type ClaudeAccount,
  cleanPrompt,
  columnOf,
  DONE_VISIBLE_DAYS,
  isArchived,
  laneOf,
  matches,
  modelChoice,
  NO_AGENT,
  NO_FILTER,
  newColumnId,
  profileAccount,
  taskPrompt,
  WORK_MODES,
  type WorkMode,
  workArgs,
} from "./board-model";

/** Color de cada columna de fábrica; las nuevas toman uno según su id. */
const COLUMN_COLORS: Record<string, string> = {
  lab: "var(--graph-cat-3)",
  todo: "color-mix(in srgb, var(--color-ice) 45%, transparent)",
  doing: "var(--color-electric-400)",
  review: "var(--color-warn)",
  done: "var(--color-ok)",
};
const columnColor = (id: string) => COLUMN_COLORS[id] ?? tagColor(id);
/** Color de una columna: las de laboratorio van siempre en lila, se llamen como se llamen. */
const LAB_COLOR = "var(--graph-cat-3)";

/** Lo que dice de su agente la terminal conectada a una tarea. */
type LinkedAgent = { agent: string | null; state: AgentState | null };

/**
 * Congela el orden de las tarjetas mientras se cambia la prioridad con clics seguidos: si no, la
 * tarjeta salta de lugar y el siguiente clic cae en la prioridad de otra.
 */
const FreezeOrder = createContext<() => void>(() => {});

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Vista Tablero: las tareas del lienzo o, si la Integración DPA está conectada y se elige, los
 * tickets de DATA&DPA.
 */
export function BoardScreen() {
  const dpa = useDpaAvailable();
  const source = useDpaStore((st) => st.source);
  return dpa && source === "dpa" ? <DpaBoard /> : <TasksBoard dpa={dpa} />;
}

/**
 * Vista Tablero (diseño «Carriles»): las tareas del lienzo del proyecto activo en columnas y,
 * si se elige, en carriles por agente (una fila por perfil de Proveedores y otra sin agente).
 * Son las mismas tareas: moverlas cambia su columna (`status`) y, de carril, su agente
 * (`agent`). Desde una tarjeta se lanza su agente en una terminal nueva, conectada a la tarea.
 */
function TasksBoard({ dpa }: { dpa: boolean }) {
  const t = useT();
  const m = t.board;
  const columns = useSettingsStore((s) => s.settings.boardColumns);
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const update = useSettingsStore((s) => s.update);
  const datas = useCanvasStore(
    useShallow((s) => s.nodes.flatMap((n) => (n.type === "task" ? [n.data] : []))),
  );
  const ids = useCanvasStore(
    useShallow((s) => s.nodes.flatMap((n) => (n.type === "task" ? [n.id] : []))),
  );
  // Tarea → sesión de la terminal conectada a ella en el lienzo (en cualquier dirección).
  const links = useCanvasStore(
    useShallow((s) => {
      const terminals = new Map(
        s.nodes.flatMap((n) => (n.type === "terminal" ? [[n.id, n.data.sessionId]] : [])),
      );
      return s.edges.flatMap((e) => {
        const to = terminals.get(e.target) ?? terminals.get(e.source);
        const task = terminals.has(e.target) ? e.source : e.target;
        return to ? [`${task}\u0000${to}`] : [];
      });
    }),
  );
  const sessions = useSessionsStore((s) => s.sessions);
  const installed = useInstalledAgents(true);
  const [filter, setFilter] = useState<BoardFilter>(NO_FILTER);
  const [editingColumns, setEditingColumns] = useState(false);
  const [editingTask, setEditingTask] = useState<string | null>(null);
  /** La tarea recién creada en el tablero: al editarla se elige si va también al lienzo. */
  const [creating, setCreating] = useState<string | null>(null);
  /** Tarea que se le está pasando a un agente (el diálogo abierto). */
  const [working, setWorking] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  /** En Hecho también se ven las archivadas (terminadas hace más de 7 días). */
  const [showArchived, setShowArchived] = useState(false);
  /** Orden congelado (ids como se ven) hasta que el mouse sale de la columna. */
  const [frozen, setFrozen] = useState<string[] | null>(null);

  const cards = useMemo<BoardCard[]>(
    () => datas.map((data, i) => ({ id: ids[i] ?? "", data })),
    [datas, ids],
  );
  const tags = useMemo(
    () => [...new Set(cards.flatMap((c) => c.data.tags))].sort((a, b) => a.localeCompare(b)),
    [cards],
  );
  // Una etiqueta que ya no existe deja de filtrar.
  const activeTag = filter.tag && tags.includes(filter.tag) ? filter.tag : null;
  const agents = useMemo(() => {
    const out = new Map<string, LinkedAgent>();
    for (const link of links) {
      const [task, sessionId] = link.split("\u0000");
      const session = sessions.find((x) => x.id === sessionId && !x.exited);
      if (task && session && !out.has(task))
        out.set(task, { agent: session.agent ?? null, state: session.agentState ?? null });
    }
    return out;
  }, [links, sessions]);

  // Agentes que se le pueden asignar a una tarea: los de Proveedores y «sin agente».
  const lanes = useMemo<AgentOption[]>(
    () => [
      ...profiles.slice(0, 6).map((p) => ({ id: p.id, provider: p.provider, profile: p })),
      { id: NO_AGENT, provider: null, profile: null },
    ],
    [profiles],
  );
  // Columna de cada tarea que pasa el filtro, ordenadas por prioridad y código.
  // Columnas de cierre (con el ícono de check): ahí las tareas están terminadas.
  const doneIds = useMemo(() => new Set(doneColumnIds(columns)), [columns]);
  const labIds = useMemo(() => labColumnIds(columns), [columns]);
  const archived = useMemo(
    () => cards.filter((c) => doneIds.has(columnOf(c.data, columns)) && isArchived(c.data)).length,
    [cards, columns, doneIds],
  );
  const cells = useMemo(() => {
    const out = new Map<string, BoardCard[]>();
    const f = { query: filter.query, priority: filter.priority, tag: activeTag };
    for (const card of cards) {
      if (!matches(card, f)) continue;
      const key = columnOf(card.data, columns);
      if (doneIds.has(key) && !showArchived && isArchived(card.data)) continue;
      out.set(key, [...(out.get(key) ?? []), card]);
    }
    for (const list of out.values()) {
      const at = (id: string) => {
        const i = frozen?.indexOf(id) ?? -1;
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      list.sort((a, b) =>
        frozen
          ? at(a.id) - at(b.id)
          : PRIORITY[b.data.priority].level - PRIORITY[a.data.priority].level ||
            a.data.code.localeCompare(b.data.code, undefined, { numeric: true }),
      );
    }
    return out;
  }, [cards, columns, doneIds, filter.query, filter.priority, activeTag, showArchived, frozen]);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const freeze = () =>
    setFrozen((current) => current ?? [...cellsRef.current.values()].flat().map((c) => c.id));

  // Las terminadas sin fecha (de antes, o que llegaron a Hecho desde el lienzo) la reciben al
  // verse: desde ahí corren sus 7 días.
  useEffect(() => {
    for (const card of cards) {
      if (doneIds.has(columnOf(card.data, columns)) && card.data.doneAt === undefined)
        useCanvasStore.getState().patchData(card.id, "task", { doneAt: Date.now() });
    }
  }, [cards, columns, doneIds]);

  const columnName = (c: BoardColumn) => c.name || m.columns[c.id] || m.newColumn;
  const setColumns = (next: BoardColumn[]) => update({ boardColumns: next });
  const patch = (id: string, data: { status?: string; agent?: string }) => {
    const before = cards.find((c) => c.id === id);
    const wasDone = before ? doneIds.has(columnOf(before.data, columns)) : false;
    const extra =
      data.status === undefined || doneIds.has(data.status) === wasDone
        ? {}
        : { doneAt: doneIds.has(data.status) ? Date.now() : undefined };
    // Al cambiar de columna, la que se veía en el lienzo por un agente vuelve a seguir la regla
    // de su columna nueva.
    const moved =
      data.status !== undefined &&
      before?.data.onCanvas === true &&
      data.status !== columnOf(before.data, columns);
    useCanvasStore
      .getState()
      .patchData(id, "task", { ...data, ...extra, ...(moved ? { onCanvas: undefined } : {}) });
  };

  /** Va a la tarea en el lienzo; si vivía solo en el tablero, antes la pone ahí. */
  const openInCanvas = (card: BoardCard) => {
    if (card.data.onCanvas === false) {
      useCanvasStore.getState().patchData(card.id, "task", { onCanvas: undefined });
      showToast(m.addedToCanvas(card.data.code));
    }
    useWorkspaceStore.getState().setView("canvas");
    useCanvasStore.getState().reveal(card.id);
  };

  /** Las tareas nuevas del tablero quedan solo aquí, salvo que al crearlas se pida el lienzo. */
  const addTask = async (status: string) => {
    const store = useCanvasStore.getState();
    const before = new Set(store.nodes.map((n) => n.id));
    await store.addNode("task", freePosition(store.nodes, visibleOrigin(store.viewport)));
    const created = useCanvasStore
      .getState()
      .nodes.find((n) => n.type === "task" && !before.has(n.id));
    if (!created) return;
    useCanvasStore.getState().patchData(created.id, "task", { onCanvas: false });
    patch(created.id, { status });
    setCreating(created.id);
    setEditingTask(created.id);
  };

  /** Agente de una tarea: el asignado o el de la terminal conectada (`NO_AGENT` si ninguno). */
  const assignedTo = (card: BoardCard) =>
    laneOf(card.data, agents.get(card.id)?.agent ?? null, lanes);
  /** Con qué se trabaja en una tarea: su agente si está instalado; si no, el principal. */
  const agentFor = (card: BoardCard) =>
    installed.find((p) => p.id === assignedTo(card)) ?? installed[0];
  /** Lanza el agente elegido en el diálogo, en una terminal conectada a la tarea. */
  const work = (card: BoardCard, choice: WorkChoice) => {
    launchWork(card, choice, columns);
    setWorking(null);
  };
  const workingCard = working ? cards.find((c) => c.id === working) : undefined;

  const drag = useCardDrag((id, status) => patch(id, { status }));

  const total = cards.length;
  const shown = [...cells.values()].reduce((n, list) => n + list.length, 0);
  const template = `repeat(${columns.length}, minmax(220px, 1fr))`;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <header className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-navy-800 border-b px-4 py-2.5">
        <div className="flex items-center gap-2">
          <BoardIcon className="size-4 text-ice/60" />
          <h1 className="m-0 font-semibold text-[14px]">{m.title}</h1>
          <span className="font-mono text-caption text-ice/50 tabular-nums">{m.count(total)}</span>
        </div>
        {dpa && <BoardSourceSwitch />}
        {total > 0 && (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <input
              type="search"
              value={filter.query}
              placeholder={m.search}
              aria-label={m.search}
              onChange={(e) => setFilter({ ...filter, query: e.target.value })}
              className="h-7 w-44 rounded-md border border-navy-800 bg-navy-975 px-2.5 text-small text-ice outline-none placeholder:text-ice/40 focus-visible:border-electric-400"
            />
            <FilterSelect
              label={m.priorityFilter}
              value={filter.priority ?? ""}
              onChange={(v) =>
                setFilter({ ...filter, priority: (v || null) as TaskPriority | null })
              }
              options={[
                { value: "", label: m.allPriorities },
                ...PRIORITY_ORDER.map((p) => ({ value: p, label: t.canvas.priority[p] })),
              ]}
            />
            {tags.length > 0 && (
              <FilterSelect
                label={m.tagFilter}
                value={activeTag ?? ""}
                onChange={(v) => setFilter({ ...filter, tag: v || null })}
                options={[
                  { value: "", label: m.allTags },
                  ...tags.map((tag) => ({ value: tag, label: `#${tag}` })),
                ]}
              />
            )}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            aria-label={m.help.open}
            title={m.help.open}
            onClick={() => setHelpOpen(true)}
            className="grid size-7 place-items-center rounded-md border border-navy-800 font-semibold text-small text-ice/70 transition-[color,border-color,transform] duration-150 hover:border-ice/25 hover:text-ice active:scale-[0.96] motion-reduce:transition-none"
          >
            ?
          </button>
          {editingColumns && columns.length < MAX_BOARD_COLUMNS && (
            <button
              type="button"
              onClick={() =>
                setColumns([...columns, { id: newColumnId(columns), name: "", icon: "dashed" }])
              }
              className="flex h-7 items-center gap-1 rounded-md border border-navy-800 border-dashed px-2.5 text-small text-ice/70 hover:border-electric-400/60 hover:text-ice"
            >
              <PlusIcon className="size-3.5" />
              {m.addColumn}
            </button>
          )}
          <button
            type="button"
            aria-pressed={editingColumns}
            onClick={() => setEditingColumns(!editingColumns)}
            className={`h-7 rounded-md border px-2.5 text-small transition-colors ${editingColumns ? "border-electric-400 bg-electric-400/12 text-ice" : "border-navy-800 text-ice/70 hover:border-ice/25 hover:text-ice"}`}
          >
            {editingColumns ? m.doneEditing : m.editColumns}
          </button>
        </div>
      </header>

      {total === 0 && !editingColumns ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <BoardIcon className="size-8 text-ice/30" />
          <p className="m-0 font-medium">{m.empty}</p>
          <p className="m-0 text-body text-ice/60">{m.emptyHint}</p>
          <button
            type="button"
            onClick={() =>
              void addTask((columns.find((c) => c.icon !== "lab") ?? columns[0])?.id ?? "todo")
            }
            className="mt-1 rounded-md bg-electric-600 px-3 py-1.5 font-medium text-white text-xs hover:bg-electric-400"
          >
            {m.newTask}
          </button>
        </div>
      ) : (
        <div className="lenz-scroll min-h-0 flex-1 overflow-auto">
          <FreezeOrder.Provider value={freeze}>
            <div className="grid min-w-full" style={{ gridTemplateColumns: template }}>
              {/* Encabezados: quedan arriba al desplazar. */}
              {columns.map((column, index) => (
                <ColumnHeader
                  key={column.id}
                  column={column}
                  name={columnName(column)}
                  color={column.icon === "lab" ? LAB_COLOR : columnColor(column.id)}
                  icon={column.icon ?? defaultColumnIcon(column.id)}
                  onIcon={(icon) =>
                    setColumns(columns.map((c) => (c.id === column.id ? { ...c, icon } : c)))
                  }
                  count={cells.get(column.id)?.length ?? 0}
                  editing={editingColumns}
                  onRename={(name) =>
                    setColumns(columns.map((c) => (c.id === column.id ? { ...c, name } : c)))
                  }
                  onMove={(step) => {
                    const next = [...columns];
                    const [moved] = next.splice(index, 1);
                    if (moved) next.splice(index + step, 0, moved);
                    setColumns(next);
                  }}
                  canMoveLeft={index > 0}
                  canMoveRight={index < columns.length - 1}
                  onRemove={
                    columns.length > 1
                      ? () => setColumns(columns.filter((c) => c.id !== column.id))
                      : undefined
                  }
                  onAdd={() => void addTask(column.id)}
                />
              ))}

              {columns.map((column, index) => {
                const key = column.id;
                return (
                  <Zone
                    key={key}
                    zone={key}
                    lab={column.icon === "lab"}
                    drag={drag}
                    onLeave={() => setFrozen(null)}
                    footer={
                      doneIds.has(key) && archived > 0 ? (
                        <button
                          type="button"
                          onClick={() => setShowArchived(!showArchived)}
                          className="mt-1 rounded-md px-2 py-1 text-left text-micro text-ice/50 transition-colors hover:bg-navy-800 hover:text-ice"
                        >
                          {showArchived
                            ? m.hideArchived
                            : m.showArchived(archived, DONE_VISIBLE_DAYS)}
                        </button>
                      ) : null
                    }
                  >
                    {(cells.get(key) ?? []).map((card) =>
                      drag.state?.id === card.id ? null : (
                        <Card
                          key={card.id}
                          card={card}
                          agent={agents.get(card.id) ?? null}
                          editing={editingTask === card.id}
                          isNew={creating === card.id}
                          onEdit={() => setEditingTask(card.id)}
                          onDoneEditing={() => {
                            setEditingTask(null);
                            setCreating(null);
                          }}
                          workLabel={
                            agentFor(card) ? m.workWith(agentFor(card)?.name ?? "") : m.noAgent
                          }
                          canWork={!!agentFor(card)}
                          onWork={() => setWorking(card.id)}
                          canvasLabel={
                            labIds.includes(key) && card.data.onCanvas !== true
                              ? m.labOnly
                              : card.data.onCanvas === false
                                ? m.addToCanvas
                                : m.openInCanvas
                          }
                          canOpen={!labIds.includes(key) || card.data.onCanvas === true}
                          onOpen={() => openInCanvas(card)}
                          onStep={(step) => {
                            const target = columns[index + step];
                            if (target) patch(card.id, { status: target.id });
                          }}
                          columnName={columnName(column)}
                          compact={doneIds.has(key)}
                          onPointerDown={(e) => drag.start(e, card.id)}
                        />
                      ),
                    )}
                  </Zone>
                );
              })}
            </div>
          </FreezeOrder.Provider>
        </div>
      )}
      {total > 0 && shown === 0 && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 m-0 text-center text-body text-ice/60">
          {m.noMatch}
        </p>
      )}
      {drag.state &&
        createPortal(
          <div
            ref={drag.setGhost}
            className="pointer-events-none fixed top-0 left-0 z-[1000] will-change-transform"
            style={{ width: drag.state.width }}
          >
            {(() => {
              const card = cards.find((c) => c.id === drag.state?.id);
              return card ? (
                <CardFace card={card} agent={agents.get(card.id) ?? null} lifted />
              ) : null;
            })()}
          </div>,
          document.body,
        )}
      {workingCard && agentFor(workingCard) && (
        <WorkDialog
          card={workingCard}
          agents={installed}
          initial={agentFor(workingCard) as AgentProfile}
          onClose={() => setWorking(null)}
          onLaunch={(choice) => work(workingCard, choice)}
        />
      )}
      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
      <Toast />
    </div>
  );
}

/**
 * Lanza el agente elegido en el diálogo, en una terminal conectada a la tarea, y se va al lienzo
 * con las dos a la vista. Lo usan el Tablero de tareas y el de DATA&DPA.
 */
export function launchWork(card: BoardCard, choice: WorkChoice, columns: readonly BoardColumn[]) {
  const m = t().board;
  const { agent, model, mode } = choice;
  const spec = launchSpec(agent);
  // Con varias cuentas de Claude, la elegida (por su carpeta, `CLAUDE_CONFIG_DIR`).
  if (agent.provider === "claude") spec.env = accountEnv(spec.env, choice.account);
  const message = cleanPrompt(choice.message);
  spec.command = [
    ...spec.command,
    ...workArgs(agent.provider, model, mode),
    ...(message ? [message] : []),
  ];
  // La terminal se llama como la tarea (LNZ-1): así se encuentra fácil.
  spec.title = card.data.code;
  // La terminal sale conectada a la tarea: si la tarea no se veía en el lienzo (solo del
  // tablero, de Laboratorio o terminada), pasa a verse para que se note con quién está.
  if (!shownOnCanvas(card.data, doneColumnIds(columns), labColumnIds(columns)))
    useCanvasStore.getState().patchData(card.id, "task", { onCanvas: true });
  const before = new Set(useCanvasStore.getState().nodes.map((n) => n.id));
  // Ya creada, se va al lienzo con la tarea y su terminal a la vista.
  void useCanvasStore
    .getState()
    .createAt("terminal", { kind: "after", nodeId: card.id }, spec)
    .then(() => {
      const terminal = useCanvasStore
        .getState()
        .nodes.find((n) => n.type === "terminal" && !before.has(n.id));
      if (!terminal) return;
      useWorkspaceStore.getState().setView("canvas");
      useCanvasStore.getState().reveal(card.id, [terminal.id]);
    });
  // Queda asignada a ese agente y, si estaba pendiente y se va a hacer, pasa a en curso.
  const here = columnOf(card.data, columns);
  useCanvasStore.getState().patchData(card.id, "task", {
    agent: agent.id,
    ...(mode === "do" && here === "todo" && columns.some((c) => c.id === "doing")
      ? { status: "doing" }
      : {}),
  });
  showToast(m.launched(agent.name, card.data.code));
}

/** Sin cuentas leídas todavía (mismo arreglo siempre: no repinta). */
const NO_ACCOUNTS: AccountLimits[] = [];

/** Lo que se eligió en el diálogo para pasarle una tarea a un agente. */
export type WorkChoice = {
  agent: AgentProfile;
  model: string;
  mode: WorkMode;
  message: string;
  /** Cuenta de Claude Code con que se lanza (si hay más de una); si no, la del perfil. */
  account?: ClaudeAccount;
};

/** Fondo y marco de los diálogos del tablero. Esc o un clic afuera cierran. */
export function Modal({
  label,
  onClose,
  width,
  children,
}: {
  label: string;
  onClose: () => void;
  width: number;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-[900] grid place-items-center bg-black/45 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="lenz-pop lenz-scroll flex max-h-full w-full flex-col overflow-auto rounded-xl border border-navy-800 bg-navy-900 shadow-overlay"
        style={{ maxWidth: width }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

const fieldLabel = "font-medium text-caption text-ice/60 uppercase tracking-[0.06em]";

/**
 * Pasarle una tarea a un agente: qué agente, con qué modelo, qué va a hacer (hacerla, solo
 * revisarla o planearla) y el mensaje, que se puede cambiar antes de lanzarlo.
 */
export function WorkDialog({
  card,
  agents,
  initial,
  onClose,
  onLaunch,
}: {
  card: BoardCard;
  agents: AgentProfile[];
  initial: AgentProfile;
  onClose: () => void;
  onLaunch: (choice: WorkChoice) => void;
}) {
  const t = useT();
  const m = t.board.work;
  const [agentId, setAgentId] = useState(initial.id);
  const [model, setModel] = useState("");
  const [mode, setMode] = useState<WorkMode>("do");
  /** El mensaje de la plantilla de cada modo; el personalizado empieza vacío. */
  const suggest = (next: WorkMode) =>
    next === "custom"
      ? ""
      : taskPrompt(card.data, {
          task: m.intro[next],
          steps: t.board.promptSteps,
          close: m.close[next] || undefined,
        });
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState(() => suggest("do"));
  const agent = agents.find((a) => a.id === agentId) ?? initial;
  const choice = modelChoice(agent.provider);
  // Cuentas de Claude Code del equipo (las mismas de la línea de uso): con más de una, se elige.
  useUsagePolling();
  const accounts = useUsageStore((s) => s.limits?.accounts ?? NO_ACCOUNTS);
  const pickAccount = agent.provider === "claude" && accounts.length > 1;
  const [accountId, setAccountId] = useState<string | null>(null);
  const account = pickAccount
    ? (accounts.find((a) => a.id === accountId) ?? profileAccount(launchSpec(agent).env, accounts))
    : undefined;
  const launch = () => onLaunch({ agent, model, mode, message, account });

  return (
    <Modal label={m.title(card.data.code)} onClose={onClose} width={500}>
      <form
        className="flex flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          launch();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            launch();
          }
        }}
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 font-semibold text-[14px] text-ice">{m.title(card.data.code)}</h2>
          <p className="m-0 truncate text-small text-ice/55">{card.data.title}</p>
        </div>

        {pickAccount && account && (
          <div className="flex flex-col gap-1.5">
            <span className={fieldLabel}>{m.account}</span>
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}
            >
              {accounts.map((a) => {
                const used = a.fiveHour ? Math.round(a.fiveHour.usedPercent) : null;
                const on = a.id === account.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAccountId(a.id)}
                    className={`flex min-w-0 flex-col items-start gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-[color,border-color,background-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none ${
                      on
                        ? "border-electric-400 bg-electric-400/10"
                        : "border-navy-800 bg-navy-975 hover:border-ice/25"
                    }`}
                  >
                    <span className="flex w-full items-center gap-1.5 text-small text-ice">
                      <ProviderLogo provider="claude" size={12} />
                      <span className="truncate font-medium">{a.name ?? m.mainAccount}</span>
                    </span>
                    {a.email && (
                      <span className="w-full truncate text-micro text-ice/55">{a.email}</span>
                    )}
                    {used !== null && (
                      <span
                        className={`text-micro tabular-nums ${used >= 80 ? "text-warn" : "text-ice/45"}`}
                      >
                        {m.accountUsed(used)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className={fieldLabel}>{m.agent}</span>
            <Dropdown
              label={m.agent}
              value={agent.id}
              onChange={(id) => {
                setAgentId(id);
                setModel("");
              }}
              listWidth={200}
              options={agents.map((a) => ({
                value: a.id,
                label: a.name,
                icon: <ProviderLogo provider={a.provider} />,
              }))}
              className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-navy-800 bg-navy-975 px-2.5 text-small text-ice hover:border-ice/25"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className={fieldLabel}>{m.model}</span>
            {choice === "list" ? (
              <Dropdown
                label={m.model}
                value={model}
                onChange={setModel}
                options={CLAUDE_MODELS.map((id) => ({
                  value: id,
                  label: m.models[id] ?? modelLabel(id),
                }))}
                className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-navy-800 bg-navy-975 px-2.5 text-small text-ice hover:border-ice/25"
              />
            ) : choice === "text" ? (
              <input
                value={model}
                maxLength={64}
                aria-label={m.model}
                placeholder={m.modelPlaceholder}
                onChange={(e) => setModel(e.target.value)}
                className="h-8 rounded-md border border-navy-800 bg-navy-975 px-2.5 text-small text-ice outline-none placeholder:text-ice/35 focus-visible:border-electric-400"
              />
            ) : (
              <p className="m-0 text-micro text-ice/50 leading-relaxed">{m.modelFixed}</p>
            )}
          </div>
        </div>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className={`${fieldLabel} mb-1.5 p-0`}>{m.mode}</legend>
          <div className="flex rounded-lg bg-navy-950 p-[3px] shadow-[inset_0_0_0_1px_var(--color-navy-800)]">
            {WORK_MODES.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id);
                  // Al personalizado se lleva lo que ya se escribió a mano; la plantilla no.
                  if (id !== "custom" || message === suggest(mode)) setMessage(suggest(id));
                  if (id === "custom") messageRef.current?.focus();
                }}
                className={`h-7 flex-1 cursor-pointer rounded-md border-0 font-medium text-small transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${
                  mode === id ? "bg-navy-800 text-ice" : "bg-transparent text-ice/60 hover:text-ice"
                }`}
              >
                {m.modes[id]}
              </button>
            ))}
          </div>
          <p className="m-0 text-micro text-ice/55">{m.modeHints[mode]}</p>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="lenz-work-message" className={fieldLabel}>
              {m.message}
            </label>
            {mode !== "custom" && message !== suggest(mode) && (
              <button
                type="button"
                onClick={() => setMessage(suggest(mode))}
                className="rounded px-1.5 py-0.5 text-micro text-ice/55 hover:bg-navy-800 hover:text-ice"
              >
                {m.reset}
              </button>
            )}
          </div>
          <textarea
            id="lenz-work-message"
            ref={messageRef}
            placeholder={m.customPlaceholder}
            // biome-ignore lint/a11y/noAutofocus: se abre para escribir el mensaje.
            autoFocus
            value={message}
            rows={6}
            onFocus={(e) => {
              const end = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(end, end);
            }}
            onChange={(e) => setMessage(e.target.value)}
            className="lenz-scroll min-h-24 resize-y rounded-md border border-navy-800 bg-navy-975 px-2.5 py-2 text-small text-ice leading-relaxed outline-none focus-visible:border-electric-400"
          />
          <p className="m-0 text-micro text-ice/45">{m.messageHint}</p>
        </div>

        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-navy-800 px-3 py-1.5 text-small text-ice/70 transition-transform duration-150 hover:text-ice active:scale-[0.96]"
          >
            {m.cancel}
          </button>
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-md bg-electric-600 px-3 py-1.5 font-medium text-small text-white transition-transform duration-150 hover:bg-electric-400 active:scale-[0.96]"
          >
            <ProviderLogo provider={agent.provider} size={12} className="brightness-200" />
            {m.launch}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Ayuda del tablero: qué es, qué significa cada ícono de columna y qué hace cada botón. */
function HelpDialog({ onClose }: { onClose: () => void }) {
  const m = useT().board;
  const h = m.help;
  const muted = "color-mix(in srgb, var(--color-ice) 65%, transparent)";
  const iconColor = (id: BoardIconId) =>
    id === "done" ? "var(--color-ok)" : id === "lab" ? "var(--color-electric-400)" : muted;
  const actions: { glyph: ReactNode; text: string }[] = [
    { glyph: "‹ ›", text: h.actions.move },
    { glyph: "✎", text: h.actions.edit },
    { glyph: "▶", text: h.actions.work },
    { glyph: <CanvasIcon className="size-3.5" />, text: h.actions.canvas },
    { glyph: <TrashIcon className="size-3.5" />, text: h.actions.delete },
  ];
  return (
    <Modal label={h.title} onClose={onClose} width={520}>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="m-0 font-semibold text-[14px] text-ice">{h.title}</h2>
            <p className="m-0 text-small text-ice/65 leading-relaxed">{h.intro}</p>
          </div>
          <SmallButton label={h.close} onClick={onClose}>
            ✕
          </SmallButton>
        </div>

        <section className="flex flex-col gap-2">
          <h3 className={`m-0 ${fieldLabel}`}>{h.iconsTitle}</h3>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {BOARD_ICONS.map((id) => (
              <li key={id} className="flex items-start gap-2.5 text-small">
                <span className="mt-[3px]">
                  <ColumnIcon icon={id} color={iconColor(id)} />
                </span>
                <span className="text-ice/75 leading-snug">
                  <strong className="font-medium text-ice">{m.icons[id]}</strong> · {h.icons[id]}
                </span>
              </li>
            ))}
          </ul>
          <p className="m-0 text-micro text-ice/50 leading-relaxed">{h.iconsNote}</p>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className={`m-0 ${fieldLabel}`}>{h.actionsTitle}</h3>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {actions.map((a) => (
              <li key={a.text} className="flex items-start gap-2.5 text-small">
                <span className="grid h-5 w-7 flex-none place-items-center rounded bg-navy-800 text-caption text-ice/80">
                  {a.glyph}
                </span>
                <span className="text-ice/75 leading-snug">{a.text}</span>
              </li>
            ))}
          </ul>
          <p className="m-0 text-micro text-ice/50 leading-relaxed">{h.actions.priority}</p>
        </section>

        <section className="flex flex-col gap-1">
          <h3 className={`m-0 ${fieldLabel}`}>{h.newTitle}</h3>
          <p className="m-0 text-small text-ice/75 leading-relaxed">{h.newText}</p>
        </section>
      </div>
    </Modal>
  );
}

/** Un agente que se le puede asignar a una tarea (o «sin agente», `profile: null`). */
type AgentOption = BoardLane & { profile: AgentProfile | null };

type DragState = { id: string; width: number; height: number };

/**
 * Arrastre de tarjetas con física: la tarjeta flota bajo el mouse, se inclina según la velocidad
 * y vuelve sola a 0; la celda de abajo muestra un hueco donde caerá; al soltar, aterriza en el
 * hueco (o vuelve a su lugar) en 220 ms con ease-out, sin rebote.
 */
function useCardDrag(onDrop: (id: string, zone: string) => void) {
  const [state, setState] = useState<DragState | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const overRef = useRef<string | null>(null);
  /** Dónde está la tarjeta flotante: la pinta el ciclo de `paint` y al montarse, `setGhost`. */
  const posRef = useRef({ x: 0, y: 0 });
  // Al montarse ya queda en su lugar (sin un cuadro en la esquina antes del primer `paint`).
  const setGhost = (el: HTMLDivElement | null) => {
    ghostRef.current = el;
    if (el && !el.style.transform)
      el.style.transform = `translate(${posRef.current.x}px,${posRef.current.y}px)`;
  };

  const start = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0 || (e.target as Element).closest("button, input, select, a")) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const off = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const origin = { x: rect.left, y: rect.top };
    const still = reducedMotion();
    let started = false;
    let frame = 0;
    let pos = { ...origin };
    posRef.current = pos;
    let last = { x: e.clientX, t: performance.now() };
    let vx = 0;
    let rot = 0;
    const startX = e.clientX;
    const startY = e.clientY;

    const paint = () => {
      const target = still ? 0 : Math.max(-8, Math.min(8, vx * 14));
      rot += (target - rot) * 0.18;
      vx *= 0.88;
      const ghost = ghostRef.current;
      if (ghost)
        ghost.style.transform = `translate(${pos.x}px,${pos.y}px) rotate(${rot}deg) scale(${still ? 1 : 1.03})`;
      frame = requestAnimationFrame(paint);
    };
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        started = true;
        setState({ id, width: rect.width, height: rect.height });
        frame = requestAnimationFrame(paint);
      }
      const now = performance.now();
      vx = vx * 0.6 + ((ev.clientX - last.x) / Math.max(1, now - last.t)) * 0.4;
      last = { x: ev.clientX, t: now };
      pos = { x: ev.clientX - off.x, y: ev.clientY - off.y };
      posRef.current = pos;
      const zone =
        document
          .elementFromPoint(ev.clientX, ev.clientY)
          ?.closest<HTMLElement>("[data-zone]")
          ?.getAttribute("data-zone") ?? null;
      if (zone !== overRef.current) {
        overRef.current = zone;
        setOver(zone);
      }
    };
    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (!started) return;
      cancelAnimationFrame(frame);
      const zone = overRef.current;
      const slot = zone ? document.querySelector<HTMLElement>("[data-slot]") : null;
      const to = slot?.getBoundingClientRect() ?? origin;
      const done = () => {
        if (zone) onDrop(id, zone);
        overRef.current = null;
        setOver(null);
        setState(null);
      };
      const ghost = ghostRef.current;
      if (!ghost) return done();
      const land = ghost.animate(
        [
          { transform: ghost.style.transform },
          { transform: `translate(${to.x}px,${to.y}px) rotate(0deg) scale(1)` },
        ],
        { duration: still ? 1 : 220, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" },
      );
      land.onfinish = done;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  return { state, over, setGhost, start };
}

type Drag = ReturnType<typeof useCardDrag>;

function Zone({
  zone,
  lab,
  drag,
  onLeave,
  footer,
  children,
}: {
  zone: string;
  /** Columna de laboratorio: fondo lila suave. */
  lab: boolean;
  drag: Drag;
  onLeave: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const over = drag.state && drag.over === zone;
  return (
    <div
      data-zone={zone}
      onPointerLeave={onLeave}
      className={`flex min-h-[72px] flex-col gap-1.5 border-navy-800/70 border-b border-l p-2 transition-colors duration-150 motion-reduce:transition-none ${over ? "bg-electric-400/[0.06]" : lab ? "bg-[color-mix(in_srgb,var(--graph-cat-3)_7%,transparent)]" : ""}`}
    >
      {children}
      {over && drag.state && (
        <div
          data-slot
          className="flex-none rounded-lg border border-electric-400/45 border-dashed"
          style={{ height: drag.state.height }}
        />
      )}
      {footer}
    </div>
  );
}

function ColumnHeader({
  column,
  name,
  color,
  icon,
  onIcon,
  count,
  editing,
  onRename,
  onMove,
  canMoveLeft,
  canMoveRight,
  onRemove,
  onAdd,
}: {
  column: BoardColumn;
  name: string;
  color: string;
  icon: BoardIconId;
  onIcon: (icon: BoardIconId) => void;
  count: number;
  editing: boolean;
  onRename: (name: string) => void;
  onMove: (step: -1 | 1) => void;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onRemove?: () => void;
  onAdd: () => void;
}) {
  const m = useT().board;
  return (
    <div
      className={`sticky top-0 z-10 flex h-10 items-center gap-2 border-navy-800 border-b border-l px-3 ${icon === "lab" ? "bg-[color-mix(in_srgb,var(--graph-cat-3)_12%,var(--color-navy-950))]" : "bg-navy-950"}`}
    >
      {editing ? (
        <Dropdown
          label={m.columnIcon}
          value={icon}
          onChange={onIcon}
          listWidth={190}
          options={BOARD_ICONS.map((id) => ({
            value: id,
            label: m.icons[id],
            icon: <ColumnIcon icon={id} color={color} />,
          }))}
          trigger={(_, open) => (
            <>
              <ColumnIcon icon={icon} color={color} />
              <DropdownChevron open={open} />
            </>
          )}
          className="flex h-7 flex-none cursor-pointer items-center gap-1 rounded-md border border-navy-800 bg-navy-975 px-1.5 hover:border-ice/25"
        />
      ) : (
        <ColumnIcon icon={icon} color={color} />
      )}
      {editing ? (
        <input
          value={column.name}
          placeholder={name}
          maxLength={MAX_COLUMN_NAME}
          aria-label={m.columnName}
          onChange={(e) => onRename(e.target.value)}
          className="h-7 min-w-0 flex-1 rounded-md border border-navy-800 bg-navy-975 px-2 text-small text-ice outline-none focus-visible:border-electric-400"
        />
      ) : (
        <h2
          className={`m-0 min-w-0 flex-1 truncate font-medium text-small ${icon === "lab" ? "text-[var(--graph-cat-3)]" : "text-ice/90"}`}
        >
          {name}
        </h2>
      )}
      {editing ? (
        <span className="flex items-center">
          <SmallButton label={m.moveLeft} disabled={!canMoveLeft} onClick={() => onMove(-1)}>
            ←
          </SmallButton>
          <SmallButton label={m.moveRight} disabled={!canMoveRight} onClick={() => onMove(1)}>
            →
          </SmallButton>
          <SmallButton label={m.removeColumn(name)} disabled={!onRemove} onClick={onRemove}>
            ✕
          </SmallButton>
        </span>
      ) : (
        <>
          <span className="font-mono text-caption text-ice/45 tabular-nums">{count}</span>
          <SmallButton label={m.newTaskIn(name)} onClick={onAdd}>
            <PlusIcon className="size-3.5" />
          </SmallButton>
        </>
      )}
    </div>
  );
}

/**
 * Ícono de una columna, todos de la misma familia: un círculo vacío, que se llena de a cuartos,
 * con check, punteado (sin empezar), tachado (bloqueado) o con pausa.
 */
function ColumnIcon({ icon, color }: { icon: BoardIconId; color: string }) {
  const pie = { quarter: 0.25, half: 0.5, threeQuarter: 0.75 }[icon as string];
  // Laboratorio: un matraz, para que se distinga de los de avance.
  if (icon === "lab")
    return (
      <svg viewBox="0 0 14 14" className="size-3.5 flex-none" aria-hidden="true">
        <path
          d="M4.1 8.7h5.8l1.5 2.6a.7.7 0 0 1-.6 1H3.2a.7.7 0 0 1-.6-1z"
          fill={color}
          opacity="0.55"
        />
        <path
          d="M5.6 1.6v4L2 11.6a.9.9 0 0 0 .8 1.3h8.4a.9.9 0 0 0 .8-1.3L8.4 5.6v-4M4.8 1.6h4.4"
          fill="none"
          stroke={color}
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  return (
    <svg viewBox="0 0 14 14" className="size-3.5 flex-none" aria-hidden="true">
      {icon === "done" ? (
        <>
          <circle cx="7" cy="7" r="6" fill={color} />
          <path
            d="M4.3 7.2l1.8 1.8 3.6-3.8"
            fill="none"
            stroke="var(--color-navy-950)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <circle
          cx="7"
          cy="7"
          r="6"
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray={icon === "dashed" ? "2 2" : undefined}
        />
      )}
      {pie !== undefined && (
        <path
          d={`M7 7 L7 3.5 A3.5 3.5 0 ${pie > 0.5 ? 1 : 0} 1 ${7 + 3.5 * Math.sin(pie * 2 * Math.PI)} ${7 - 3.5 * Math.cos(pie * 2 * Math.PI)} Z`}
          fill={color}
        />
      )}
      {icon === "blocked" && (
        <path d="M3.2 10.8 10.8 3.2" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      )}
      {icon === "paused" && (
        <path d="M5.6 4.8v4.4M8.4 4.8v4.4" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      )}
    </svg>
  );
}

/**
 * Prioridad como en la tarea del lienzo: una píldora con sus barras y su nombre, en su color.
 * Un clic pasa a la siguiente (alta → media → baja).
 */
function PriorityChip({ card, interactive }: { card: BoardCard; interactive: boolean }) {
  const t = useT();
  const freeze = useContext(FreezeOrder);
  const { priority } = card.data;
  const color = PRIORITY[priority].color;
  const style = {
    color,
    borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
    background: `color-mix(in srgb, ${color} 10%, transparent)`,
  };
  const content = (
    <>
      <PriorityBars priority={priority} />
      {t.canvas.priority[priority]}
    </>
  );
  const className = "flex items-center gap-1.5 rounded-full border px-2 py-px text-micro";
  if (!interactive)
    return (
      <span className={className} style={style}>
        {content}
      </span>
    );
  return (
    <button
      type="button"
      title={t.canvas.task.changePriority}
      onClick={() => {
        freeze();
        const i = PRIORITY_ORDER.indexOf(priority);
        useCanvasStore.getState().patchData(card.id, "task", {
          priority: PRIORITY_ORDER[(i + 1) % PRIORITY_ORDER.length] ?? "medium",
        });
      }}
      className={`${className} cursor-pointer transition-[transform,filter] duration-150 hover:brightness-125 active:scale-[0.96]`}
      style={style}
    >
      {content}
    </button>
  );
}

/** Prioridad como tres barras de alto creciente (las de su nivel, en su color). */
function PriorityBars({ priority }: { priority: TaskPriority }) {
  const level = PRIORITY[priority].level;
  return (
    <span className="inline-flex h-2.5 items-end gap-[1.5px]" aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <i
          key={n}
          className="w-[2.5px] rounded-[1px]"
          style={{
            height: n * 3 + 1,
            background: "currentColor",
            opacity: n <= level ? 1 : 0.25,
          }}
        />
      ))}
    </span>
  );
}

/** Un filtro del encabezado, con la lista desplegable de Lenz. */
function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Dropdown
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-md border bg-navy-975 px-2.5 text-small transition-colors hover:border-ice/25 ${value ? "border-electric-400/60 text-ice" : "border-navy-800 text-ice/70"}`}
    />
  );
}

export function SmallButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-6 place-items-center rounded-md text-caption text-ice/60 transition-transform duration-150 hover:bg-navy-800 hover:text-ice enabled:active:scale-[0.96] disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Lo que se ve de una tarjeta (también la que flota al arrastrar). */
function CardFace({
  card,
  agent,
  lifted = false,
  actions,
  footer,
  interactive = false,
  compact = false,
}: {
  card: BoardCard;
  agent: LinkedAgent | null;
  lifted?: boolean;
  actions?: ReactNode;
  /** Al final de la última fila (p. ej. «Al lienzo» en las que viven solo en el tablero). */
  footer?: ReactNode;
  /** La prioridad se cambia con un clic (en la tarjeta; no en la que flota al arrastrar). */
  interactive?: boolean;
  /** Una sola línea: las terminadas ocupan poco. */
  compact?: boolean;
}) {
  const t = useT();
  const m = t.board;
  const { data } = card;
  const doneItems = data.items.filter((i) => i.done).length;
  const finished = compact;
  // Del agente solo se muestra lo que pide atención: trabajando o te necesita.
  const live = agent && (agent.state === "working" || agent.state === "needsInput");
  if (compact)
    return (
      <div
        className={`group flex items-center gap-2 rounded-md border px-2 py-1 ${lifted ? "border-electric-400/50 bg-navy-900 shadow-[0_20px_44px_rgb(0_0_0/0.5)]" : "border-transparent bg-navy-900/40 hover:border-navy-800 hover:bg-navy-900"}`}
      >
        <svg viewBox="0 0 14 14" className="size-3 flex-none text-ok" aria-hidden="true">
          <path
            d="M3 7.4l2.6 2.6L11 4.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="font-mono text-micro text-ice/40">{data.code}</span>
        <span className="min-w-0 flex-1 truncate text-micro text-ice/50 line-through decoration-ice/25">
          {data.title}
        </span>
        <span className="flex items-center">{actions}</span>
      </div>
    );
  return (
    <div
      className={`group flex flex-col gap-1.5 rounded-lg border bg-navy-900 px-2.5 py-2 ${lifted ? "border-electric-400/50 shadow-[0_20px_44px_rgb(0_0_0/0.5)]" : "border-navy-800 hover:border-ice/20"}`}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono text-micro text-ice/45">{data.code}</span>
        <PriorityChip card={card} interactive={interactive} />
        <span className="ml-auto flex items-center gap-0.5">{actions}</span>
      </div>
      <p
        className={`m-0 text-small leading-snug ${finished ? "text-ice/45 line-through decoration-ice/30" : "text-ice/90"}`}
      >
        {data.title}
      </p>
      {data.description.trim() && (
        <p className="m-0 line-clamp-2 whitespace-pre-line text-micro text-ice/50 leading-relaxed">
          {data.description}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {data.tags.map((tag) => (
          <span key={tag} className="font-mono text-micro" style={{ color: tagColor(tag) }}>
            #{tag}
          </span>
        ))}
        {live && (
          <span
            className={`flex items-center gap-1 font-mono text-micro ${agent.state === "needsInput" ? "text-warn" : "text-ice/55"}`}
          >
            <span
              className={`size-1.5 rounded-full ${agent.state === "working" ? "animate-pulse bg-ok motion-reduce:animate-none" : "bg-warn"}`}
            />
            {m.agentStates[agent.state ?? "working"]}
          </span>
        )}
        {data.items.length > 0 && (
          <span className="ml-auto font-mono text-micro text-ice/45 tabular-nums">
            {doneItems}/{data.items.length}
          </span>
        )}
        {footer}
      </div>
    </div>
  );
}

/** Editar título y descripción en la misma tarjeta. Enter (o Mod+Enter en la descripción) guarda; Esc cancela. */
function CardEditor({
  card,
  isNew,
  onDone,
}: {
  card: BoardCard;
  /** Recién creada: se elige si va también al lienzo (si no, queda solo en el tablero). */
  isNew: boolean;
  onDone: () => void;
}) {
  const m = useT().board;
  const [title, setTitle] = useState(card.data.title);
  const [description, setDescription] = useState(card.data.description);
  const [toCanvas, setToCanvas] = useState(false);
  const save = () => {
    const next = title.trim();
    useCanvasStore.getState().patchData(card.id, "task", {
      ...(next ? { title: next } : {}),
      description: description.trim(),
      ...(isNew && toCanvas ? { onCanvas: undefined } : {}),
    });
    onDone();
  };
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-electric-400/60 bg-navy-900 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onDone();
        }
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: al editar, se escribe enseguida.
        autoFocus
        value={title}
        aria-label={m.taskTitle}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setTitle(e.target.value)}
        className="h-7 rounded-md border border-navy-800 bg-navy-975 px-2 text-small text-ice outline-none focus-visible:border-electric-400"
      />
      <textarea
        value={description}
        placeholder={m.descriptionPlaceholder}
        aria-label={m.description}
        rows={3}
        onChange={(e) => setDescription(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
        className="lenz-scroll min-h-16 resize-y rounded-md border border-navy-800 bg-navy-975 px-2 py-1.5 text-small text-ice leading-relaxed outline-none placeholder:text-ice/35 focus-visible:border-electric-400"
      />
      <div className="flex items-center justify-end gap-1.5">
        {isNew && (
          // Un ícono que se prende: encendido, la tarea va también al lienzo.
          <button
            type="button"
            aria-pressed={toCanvas}
            aria-label={m.putOnCanvasHint}
            title={m.putOnCanvasHint}
            onClick={() => setToCanvas(!toCanvas)}
            className={`mr-auto grid size-7 place-items-center rounded-md border transition-[color,border-color,background-color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none ${
              toCanvas
                ? "border-electric-400 bg-electric-400/15 text-electric-400"
                : "border-navy-800 text-ice/45 hover:border-ice/25 hover:text-ice"
            }`}
          >
            <CanvasIcon className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onDone}
          className="rounded-md border border-navy-800 px-2.5 py-1 text-small text-ice/70 transition-transform duration-150 hover:text-ice active:scale-[0.96]"
        >
          {m.cancel}
        </button>
        <button
          type="submit"
          className="rounded-md bg-electric-600 px-2.5 py-1 font-medium text-small text-white transition-transform duration-150 hover:bg-electric-400 active:scale-[0.96]"
        >
          {m.save}
        </button>
      </div>
    </form>
  );
}

type CardProps = {
  card: BoardCard;
  agent: LinkedAgent | null;
  editing: boolean;
  isNew: boolean;
  onEdit: () => void;
  onDoneEditing: () => void;
  workLabel: string;
  canWork: boolean;
  onWork: () => void;
  canvasLabel: string;
  canOpen: boolean;
  onOpen: () => void;
  onStep: (step: -1 | 1) => void;
  columnName: string;
  /** En Hecho: una sola línea (código y título tachado). */
  compact?: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
};

function Card({
  card,
  agent,
  editing,
  isNew,
  onEdit,
  onDoneEditing,
  workLabel,
  canWork,
  onWork,
  canvasLabel,
  canOpen,
  onOpen,
  onStep,
  columnName,
  compact = false,
  onPointerDown,
}: CardProps) {
  const m = useT().board;
  // Eliminar pide confirmar con un segundo clic; al sacar el mouse de la tarjeta se cancela.
  const [confirming, setConfirming] = useState(false);
  if (editing) return <CardEditor card={card} isNew={isNew} onDone={onDoneEditing} />;
  // Vive solo en el tablero (y no está en un laboratorio): se puede llevar al lienzo.
  const boardOnly = card.data.onCanvas === false && canOpen;
  const remove = () => {
    useCanvasStore.getState().removeNodes([card.id]);
    showToast(m.deleted(card.data.code));
  };
  return (
    <article
      onPointerLeave={() => setConfirming(false)}
      aria-label={m.cardLabel(card.data.code, card.data.title, columnName)}
      onPointerDown={onPointerDown}
      // Doble clic sobre la tarjeta la edita; sobre un botón (p. ej. la prioridad, que se cambia
      // con clics seguidos) no.
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest("button")) onEdit();
      }}
      className="group cursor-grab touch-none select-none active:cursor-grabbing"
    >
      <CardFace
        card={card}
        agent={agent}
        interactive
        compact={compact}
        footer={
          boardOnly && !compact ? (
            <button
              type="button"
              title={m.putOnCanvasHint}
              onClick={onOpen}
              className="ml-auto flex items-center gap-1 rounded border border-navy-800 border-dashed px-1.5 py-px text-micro text-ice/50 transition-[color,border-color,transform] duration-150 hover:border-electric-400/60 hover:text-ice active:scale-[0.96] motion-reduce:transition-none"
            >
              <CanvasIcon className="size-3" />
              {m.toCanvas}
            </button>
          ) : null
        }
        actions={
          // Al pasar el mouse (o con el teclado). Ocultos no atajan el clic: se arrastra desde ahí.
          confirming ? (
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={remove}
                className="rounded-md bg-err/15 px-2 py-0.5 font-medium text-err text-micro transition-transform duration-150 hover:bg-err/25 active:scale-[0.96]"
              >
                {m.confirmDelete}
              </button>
              <SmallButton label={m.cancel} onClick={() => setConfirming(false)}>
                ✕
              </SmallButton>
            </span>
          ) : (
            <span className="pointer-events-none flex items-center opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 motion-reduce:transition-none">
              <SmallButton label={m.moveLeft} onClick={() => onStep(-1)}>
                ‹
              </SmallButton>
              <SmallButton label={m.moveRight} onClick={() => onStep(1)}>
                ›
              </SmallButton>
              <SmallButton label={m.edit} onClick={onEdit}>
                ✎
              </SmallButton>
              <SmallButton label={workLabel} disabled={!canWork} onClick={onWork}>
                ▶
              </SmallButton>
              {!boardOnly && (
                <SmallButton label={canvasLabel} disabled={!canOpen} onClick={onOpen}>
                  <CanvasIcon className="size-3.5" />
                </SmallButton>
              )}
              <SmallButton label={m.delete} onClick={() => setConfirming(true)}>
                <TrashIcon className="size-3.5" />
              </SmallButton>
            </span>
          )
        }
      />
    </article>
  );
}
