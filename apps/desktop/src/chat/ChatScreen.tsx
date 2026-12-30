import {
  type ClipboardEvent,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AgentProfile, launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import {
  accountEnv,
  type ClaudeAccount,
  claudeFamilies,
  profileAccount,
  workArgs,
} from "@/board/board-model";
import { BrowserView } from "@/browser/BrowserView";
import { sessionBrowserId, useBrowserOpen } from "@/browser/browser-session";
import { levelColor } from "@/canvas/CanvasUsage";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { Dropdown, DropdownChevron } from "@/components/ui/Dropdown";
import { IconButton } from "@/components/ui/IconButton";
import {
  AccountIcon,
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  AttachIcon,
  BrowserIcon,
  CanvasIcon,
  ChatIcon,
  ChevronRightIcon,
  CloseIcon,
  ContextIcon,
  ConversationIcon,
  DoneIcon,
  EditIcon,
  GitIcon,
  MoreIcon,
  NewFolderIcon,
  PermissionIcon,
  PinIcon,
  PlusIcon,
  RefreshIcon,
  ResetIcon,
  SearchIcon,
  SlashIcon,
  SpinnerIcon,
  StopIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { renderMarkdown } from "@/explorer/preview";
import { useT } from "@/i18n/i18n";
import {
  type AgentState,
  type ChatConversation,
  hasBackend,
  type LimitWindow,
  onFileDrop,
  pickFiles,
  type SessionInfo,
  savePastedImage,
  searchChats,
  writeInput,
} from "@/lib/ipc";
import { bindingFor, matches } from "@/lib/shortcuts";
import type { ChatGroup } from "@/settings/persistence";
import { useCanvasStore } from "@/stores/canvas-store";
import { useChatStore } from "@/stores/chat-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { showToast } from "@/stores/toast-store";
import { useUsagePolling, useUsageStore } from "@/stores/usage-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  type AssistantBlock,
  buildItems,
  type ChatItem,
  groupParts,
  modelLabel,
  shortTokens,
  singleQuestion,
  type ToolCall,
  toolActivity,
  toolNames,
  toolSummary,
  waitingCall,
} from "./chat-model";
import {
  CLAUDE_COMMANDS,
  filterCommands,
  loadUserCommands,
  type SlashCommand,
  slashQuery,
} from "./slash-commands";

/** Cada cuánto se mira si la conversación abierta tiene mensajes nuevos. */
const POLL_MS = 1200;
/** Más seguido mientras Claude trabaja o hay un mensaje enviado esperando: se ve antes. */
const BUSY_POLL_MS = 500;
/** Cada cuánto se relee la lista de conversaciones del proyecto. */
const LIST_MS = 15_000;
/** Si la terminal reanudada no informa su conversación en este tiempo, se deja de esperar. */
const RESUME_WAIT_MS = 30_000;
/** Lo más que se espera a que Claude arranque antes de mandarle el primer mensaje. */
const START_WAIT_MS = 20_000;
/** Un respiro tras el aviso de arranque: la pantalla de Claude tarda un poco en aceptar texto. */
const START_SETTLE_MS = 600;
/** Espera tras la última tecla antes de buscar dentro de los mensajes. */
const SEARCH_DELAY_MS = 300;
/** Tras enviar, se da por hecho que Claude está con eso aunque su hook tarde en avisarlo. */
const ASSUME_WORKING_MS = 15_000;
/** Ancho de lectura del chat (mensajes y caja de texto). */
const COLUMN = "mx-auto w-full max-w-[760px]";

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Manda un mensaje a la terminal, como si se escribiera ahí. */
async function sendToSession(sessionId: string, text: string) {
  // Varias líneas van como pegado (bracketed paste): si no, cada salto de línea enviaría.
  await writeInput(sessionId, text.includes("\n") ? `\x1b[200~${text}\x1b[201~` : text);
  // El Enter aparte: si va pegado al texto, algunas versiones lo toman como parte de él.
  await sleep(60);
  await writeInput(sessionId, "\r");
}

/** Espera a que el agente de la sesión arranque (su hook de inicio lo informa) o se rinde. */
function waitForAgent(sessionId: string): Promise<void> {
  const ready = () =>
    useSessionsStore.getState().sessions.some((s) => s.id === sessionId && s.agent === "claude");
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useSessionsStore.subscribe(() => {
      if (!ready()) return;
      stop();
      window.clearTimeout(timer);
      resolve();
    });
    const timer = window.setTimeout(() => {
      stop();
      resolve();
    }, START_WAIT_MS);
  });
}

/** La terminal viva donde corre la conversación `id`, si hay una. */
function liveSessionOf(sessions: SessionInfo[], id: string | null): SessionInfo | undefined {
  if (!id) return undefined;
  return sessions.find((s) => s.conversation === id && !s.exited && !s.dormant);
}

/** La cuenta de siempre (`~/.claude`) no necesita `CLAUDE_CONFIG_DIR`. */
const isDefaultAccount = (dir: string) => /[\\/]\.claude[\\/]?$/.test(dir);

/** Sin mayúsculas ni tildes, para buscar en los títulos. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/**
 * Vista Chat: las conversaciones de Claude Code del proyecto activo, leídas como chat. Las que
 * corren en una terminal se siguen en vivo y se les puede escribir (el texto va a su terminal);
 * las anteriores se pueden reanudar, y se puede empezar un chat nuevo. Ver ADR 0013.
 */
export function ChatScreen() {
  const t = useT().chat;
  // La carpeta del proyecto activo (cambia al cambiar de proyecto en el rail).
  const cwd = useSettingsStore((s) => {
    const { projects, activeProject, explorerRoot } = s.settings;
    return projects.find((p) => p.id === activeProject)?.path ?? explorerRoot;
  });
  const { conversations: found, selected, listLoading, newChat, pending } = useChatStore();
  const sessions = useSessionsStore((s) => s.sessions);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const titles = useSettingsStore((s) => s.settings.chatTitles);
  const pinnedIds = useSettingsStore((s) => s.settings.chatPinned);
  const archivedIds = useSettingsStore((s) => s.settings.chatArchived);
  const groups = useSettingsStore((s) => s.settings.chatGroups);
  const groupOf = useSettingsStore((s) => s.settings.chatGroupOf);
  // Con el nombre que les puso el usuario, si les puso uno.
  const conversations = useMemo(
    () => found.map((c) => (titles[c.id] ? { ...c, title: titles[c.id] ?? c.title } : c)),
    [found, titles],
  );
  const hits = useMessageSearch(cwd, query);

  // Chat nuevo: en cuanto Claude crea la conversación (sus hooks la informan), se abre.
  const pendingConversation = pending
    ? (sessions.find((s) => s.id === pending.sessionId)?.conversation ?? null)
    : null;
  // Lo pendiente se suelta recién con la conversación ya abierta: si no, en el medio volvía a
  // verse la pantalla vacía del chat nuevo.
  // El primer mensaje se lleva a la conversación (`carry`): mientras carga se sigue viendo
  // enviado, con Claude trabajando, hasta que llega la respuesta.
  useEffect(() => {
    if (!pendingConversation) return;
    const text = useChatStore.getState().pending?.text;
    void (async () => {
      await useChatStore.getState().loadList(cwd);
      await useChatStore.getState().select(pendingConversation, text);
      useChatStore.getState().setPending(null);
    })();
  }, [pendingConversation, cwd]);

  // Si la terminal de la conversación abierta pasa a otra (`/clear`), el chat la sigue.
  const follow = useRef<{ conversation: string; session: string } | null>(null);
  useEffect(() => {
    const current = liveSessionOf(sessions, selected);
    if (current && selected) {
      follow.current = { conversation: selected, session: current.id };
      return;
    }
    const last = follow.current;
    if (!last || last.conversation !== selected) return;
    const moved = sessions.find((s) => s.id === last.session && !s.exited && !s.dormant);
    if (!moved?.conversation || moved.conversation === selected) return;
    const next = moved.conversation;
    follow.current = { conversation: next, session: moved.id };
    void useChatStore
      .getState()
      .loadList(cwd)
      .then(() => useChatStore.getState().select(next));
  }, [sessions, selected, cwd]);

  // La lista: al entrar, al cambiar de proyecto, cada tanto y al volver a la ventana.
  useEffect(() => {
    const load = () => void useChatStore.getState().loadList(cwd);
    load();
    const timer = window.setInterval(load, LIST_MS);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [cwd]);

  // La conversación abierta se sigue en vivo (más seguido si Claude está con algo).
  const waiting = useChatStore((s) => s.outbox.length > 0);
  const busy = waiting || liveSessionOf(sessions, selected)?.agentState === "working";
  useEffect(() => {
    if (!selected) return;
    const every = busy ? BUSY_POLL_MS : POLL_MS;
    const timer = window.setInterval(() => void useChatStore.getState().poll(), every);
    return () => window.clearInterval(timer);
  }, [selected, busy]);

  // Buscar: por el título y, desde el daemon, dentro de los mensajes.
  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = conversations.filter(
    (c) => words.every((w) => fold(c.title).includes(w)) || !!hits.found[c.id],
  );
  const archived = new Set(archivedIds);
  const pinned = new Set(pinnedIds);
  // Buscando, las archivadas también salen.
  const visible = shown.filter((c) => !archived.has(c.id) || words.length > 0);
  const pinnedList = visible.filter((c) => pinned.has(c.id));
  const groupOfConv = (c: ChatConversation) =>
    groups.some((g) => g.id === groupOf[c.id]) ? groupOf[c.id] : undefined;
  const rest = visible.filter((c) => !pinned.has(c.id) && !groupOfConv(c));
  const live = rest.filter((c) => liveSessionOf(sessions, c.id));
  const past = byDay(
    rest.filter((c) => !liveSessionOf(sessions, c.id)),
    Date.now(),
  );
  const archivedList = conversations.filter((c) => archived.has(c.id));
  const snippets = words.length > 0 ? hits.found : {};

  if (!cwd) return <Empty text={t.noProject} />;

  return (
    <div className="flex h-full min-h-0">
      <aside
        aria-label={t.listTitle}
        className="flex w-[272px] shrink-0 flex-col border-navy-800 border-r bg-navy-975"
      >
        <div className="flex shrink-0 flex-col gap-2 p-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              aria-pressed={newChat}
              onClick={() => useChatStore.getState().startNewChat()}
              className={`flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-body transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${newChat ? "border-electric-400/40 bg-electric-400/10 text-ice" : "border-navy-800 bg-navy-900 text-ice/85 hover:border-ice/20 hover:text-ice"}`}
            >
              <PlusIcon className="size-4 text-electric-400" />
              {t.newChat}
            </button>
            <button
              type="button"
              aria-label={t.newGroup}
              title={t.newGroup}
              onClick={() => createGroup(t.newGroup)}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-navy-800 bg-navy-900 text-ice/60 transition-colors hover:border-ice/20 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
            >
              <NewFolderIcon className="size-4" />
            </button>
          </div>
          <div className="flex h-7 items-center gap-1.5 rounded-md bg-ice/[0.04] px-2 focus-within:bg-ice/[0.07]">
            <SearchIcon className="size-3.5 shrink-0 text-ice/40" />
            <input
              type="search"
              value={query}
              placeholder={t.search}
              aria-label={t.search}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  setQuery("");
                }
              }}
              className="min-w-0 flex-1 border-0 bg-transparent text-caption text-ice outline-none placeholder:text-ice/40"
            />
            <button
              type="button"
              aria-label={t.refresh}
              title={t.refresh}
              disabled={listLoading}
              onClick={() => void useChatStore.getState().loadList(cwd)}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded border-0 bg-transparent text-ice/40 hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 disabled:opacity-40"
            >
              <RefreshIcon className="size-3" />
            </button>
          </div>
        </div>
        <div className="lenz-scroll min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {conversations.length === 0 && !listLoading && (
            <p className="m-0 px-2 py-3 text-caption text-ice/50 leading-relaxed">{t.empty}</p>
          )}
          {conversations.length > 0 && shown.length === 0 && !hits.searching && (
            <p className="m-0 px-2 py-3 text-caption text-ice/50">{t.noMatch}</p>
          )}
          {hits.searching && (
            <p className="m-0 flex items-center gap-2 px-2 py-2 text-caption text-ice/45">
              <span aria-hidden className="lenz-pulse size-1.5 rounded-full bg-electric-400" />
              {t.searching}
            </p>
          )}
          {pinnedList.length > 0 && (
            <ListGroup
              title={t.pinned}
              items={pinnedList}
              sessions={sessions}
              snippets={snippets}
            />
          )}
          {groups.map((g) => {
            const items = visible.filter((c) => !pinned.has(c.id) && groupOfConv(c) === g.id);
            if (words.length > 0 && items.length === 0) return null;
            return (
              <GroupSection
                key={g.id}
                group={g}
                items={items}
                sessions={sessions}
                snippets={snippets}
              />
            );
          })}
          {live.length > 0 && (
            <ListGroup title={t.live} items={live} sessions={sessions} snippets={snippets} />
          )}
          {past.map(
            (group) =>
              group.items.length > 0 && (
                <ListGroup
                  key={group.day}
                  title={t[group.day]}
                  items={group.items}
                  sessions={sessions}
                  snippets={snippets}
                />
              ),
          )}
          {words.length === 0 && archivedList.length > 0 && (
            <>
              <button
                type="button"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((v) => !v)}
                className="mt-3 flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2 py-1 text-left text-caption text-ice/40 hover:text-ice/75"
              >
                <ArchiveIcon className="size-3.5" />
                {showArchived ? t.hideArchived : t.showArchived(archivedList.length)}
              </button>
              {showArchived && (
                <ListGroup title={t.archived} items={archivedList} sessions={sessions} />
              )}
            </>
          )}
        </div>
      </aside>
      <section className="lenz-chat-bg relative flex min-w-0 flex-1 flex-col">
        {newChat ? (
          <NewChat cwd={cwd} />
        ) : selected ? (
          <Conversation
            conversation={conversations.find((c) => c.id === selected) ?? null}
            id={selected}
            cwd={cwd}
            live={liveSessionOf(sessions, selected)}
            initialFind={query.trim()}
          />
        ) : (
          <Empty text={t.pick} />
        )}
      </section>
      {selected && !newChat && (
        <ChatBrowser session={liveSessionOf(sessions, selected)?.id ?? null} />
      )}
    </div>
  );
}

/**
 * El navegador del Claude de esta conversación, en vivo al costado (ADR 0015). Aparece cuando
 * Claude lo abre; se puede esconder y volver a mostrar.
 */
function ChatBrowser({ session }: { session: string | null }) {
  const m = useT().canvas.browser;
  const id = session ? sessionBrowserId(session) : null;
  const open = useBrowserOpen(id);
  const [hidden, setHidden] = useState<string | null>(null);
  if (!id || !open) return null;
  if (hidden === id) {
    return (
      <button
        type="button"
        onClick={() => setHidden(null)}
        className="flex w-9 flex-none cursor-pointer flex-col items-center gap-2 border-0 border-navy-800 border-l bg-navy-950 pt-3 text-ice/60 hover:text-ice"
        title={m.showInChat}
        aria-label={m.showInChat}
      >
        <BrowserIcon className="size-4" />
      </button>
    );
  }
  return (
    <aside className="flex w-[44%] min-w-[380px] max-w-[760px] flex-none flex-col border-navy-800 border-l bg-navy-900">
      <div className="flex items-center gap-2 border-navy-800 border-b px-3 py-2">
        <BrowserIcon className="size-3.5 text-electric-400" />
        <span className="font-semibold text-body">{m.defaultTitle}</span>
        <span className="text-caption text-ice/50">{m.live}</span>
        <IconButton label={m.hideInChat} className="ml-auto" onClick={() => setHidden(id)}>
          <CloseIcon className="size-3.5" />
        </IconButton>
      </div>
      <BrowserView id={id} />
    </aside>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex max-w-[340px] flex-col items-center gap-3 text-center">
        <span className="grid size-11 place-items-center rounded-2xl border border-navy-800 bg-navy-900 text-ice/50">
          <ChatIcon className="size-5" />
        </span>
        <p className="m-0 text-balance text-body text-ice/55 leading-relaxed">{text}</p>
      </div>
    </div>
  );
}

type Day = "today" | "yesterday" | "thisWeek" | "olderGroup";

/** Las conversaciones anteriores por fecha: hoy, ayer, esta semana y más antiguas. */
function byDay(items: ChatConversation[], now: number): { day: Day; items: ChatConversation[] }[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime();
  const dayMs = 86_400_000;
  const groups: Record<Day, ChatConversation[]> = {
    today: [],
    yesterday: [],
    thisWeek: [],
    olderGroup: [],
  };
  for (const c of items) {
    const day: Day =
      c.modifiedMs >= today
        ? "today"
        : c.modifiedMs >= today - dayMs
          ? "yesterday"
          : c.modifiedMs >= today - 6 * dayMs
            ? "thisWeek"
            : "olderGroup";
    groups[day].push(c);
  }
  return (Object.keys(groups) as Day[]).map((day) => ({ day, items: groups[day] }));
}

/** Busca dentro de los mensajes (en el daemon) un momento después de dejar de escribir. */
function useMessageSearch(cwd: string | null, query: string) {
  const [found, setFound] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!cwd || q.length < 2 || !hasBackend()) {
      setFound({});
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchChats(cwd, q)
        .then((list) => {
          if (alive) setFound(Object.fromEntries(list.map((h) => [h.id, h.snippet])));
        })
        .catch(() => {
          if (alive) setFound({});
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [cwd, query]);
  return { found, searching };
}

function ListGroup({
  title,
  items,
  sessions,
  snippets = {},
}: {
  /** Sin título: la lista va debajo de otro encabezado (un grupo). */
  title: string | null;
  items: ChatConversation[];
  sessions: SessionInfo[];
  /** Lo encontrado dentro de los mensajes, en lugar de la última respuesta. */
  snippets?: Record<string, string>;
}) {
  const selected = useChatStore((s) => s.selected);
  const doneUnseen = useSessionsStore((s) => s.doneUnseen);
  return (
    <section className={title ? "pt-2" : ""}>
      {title && (
        <h3 className="m-0 px-2 pb-1 font-medium text-[10.5px] text-ice/40 uppercase tracking-[0.08em]">
          {title}
        </h3>
      )}
      <ul className="m-0 flex list-none flex-col gap-px p-0">
        {items.map((c) => {
          const session = liveSessionOf(sessions, c.id);
          const state = session?.agentState ?? null;
          // Terminó sin que la vieras, o te necesita: se pinta hasta que la abras.
          const attention =
            state === "needsInput"
              ? "needs"
              : state === "done" && session && doneUnseen[session.id]
                ? "done"
                : null;
          const active = c.id === selected;
          return (
            <ListItem
              key={c.id}
              conversation={c}
              state={state}
              attention={c.id === selected ? null : attention}
              active={active}
              snippet={snippets[c.id]}
            />
          );
        })}
      </ul>
    </section>
  );
}

/** Crea un grupo (con la conversación `with`, si se da) y lo deja listo para ponerle nombre. */
function createGroup(name: string, with_?: string) {
  const { chatGroups, chatGroupOf } = useSettingsStore.getState().settings;
  const id = `g${Date.now().toString(36)}`;
  useSettingsStore.getState().update({
    chatGroups: [...chatGroups, { id, name, collapsed: false }],
    chatGroupOf: with_ ? { ...chatGroupOf, [with_]: id } : chatGroupOf,
  });
  useChatStore.getState().setEditingGroup(id);
}

/** Pasa una conversación a un grupo, o la saca de todos con `null`. */
function moveToGroup(conversation: string, group: string | null) {
  const groupOf = { ...useSettingsStore.getState().settings.chatGroupOf };
  if (group) groupOf[conversation] = group;
  else delete groupOf[conversation];
  useSettingsStore.getState().update({ chatGroupOf: groupOf });
}

function patchGroup(id: string, patch: Partial<ChatGroup>) {
  const groups = useSettingsStore.getState().settings.chatGroups;
  useSettingsStore
    .getState()
    .update({ chatGroups: groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
}

/** Quita el grupo; sus conversaciones vuelven a la lista. */
function deleteGroup(id: string) {
  const { chatGroups, chatGroupOf } = useSettingsStore.getState().settings;
  useSettingsStore.getState().update({
    chatGroups: chatGroups.filter((g) => g.id !== id),
    chatGroupOf: Object.fromEntries(Object.entries(chatGroupOf).filter(([, g]) => g !== id)),
  });
}

/** Un grupo de la lista: su nombre (se pliega al hacer clic) y sus conversaciones. */
function GroupSection({
  group,
  items,
  sessions,
  snippets,
}: {
  group: ChatGroup;
  items: ChatConversation[];
  sessions: SessionInfo[];
  snippets: Record<string, string>;
}) {
  const t = useT().chat;
  const editing = useChatStore((s) => s.editingGroup === group.id);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const doneUnseen = useSessionsStore((s) => s.doneUnseen);
  // Plegado, igual se ve si alguna terminó o te necesita.
  const alert = items.some((c) => {
    const session = liveSessionOf(sessions, c.id);
    return (
      session?.agentState === "needsInput" ||
      (session?.agentState === "done" && doneUnseen[session.id])
    );
  });

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      ) {
        setMenu(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  const rename = (name: string) => {
    useChatStore.getState().setEditingGroup(null);
    patchGroup(group.id, { name: name.trim() || t.newGroup });
  };
  const option =
    "flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-caption text-ice/80 hover:bg-ice/[0.07] hover:text-ice [&>svg]:size-3.5 [&>svg]:text-ice/50";

  return (
    <section className="pt-2">
      <div ref={ref} className="group/head relative">
        {editing ? (
          <input
            // biome-ignore lint/a11y/noAutofocus: el grupo se acaba de crear o se pidió renombrarlo.
            autoFocus
            defaultValue={group.name}
            aria-label={t.groupName}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => rename(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") rename(e.currentTarget.value);
              if (e.key === "Escape") {
                e.stopPropagation();
                useChatStore.getState().setEditingGroup(null);
              }
            }}
            className="h-7 w-full rounded-md border border-electric-400/50 bg-navy-900 px-2 text-caption text-ice outline-none"
          />
        ) : (
          <button
            type="button"
            aria-expanded={!group.collapsed}
            onClick={() => patchGroup(group.id, { collapsed: !group.collapsed })}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(true);
            }}
            className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 text-left text-caption text-ice/60 hover:bg-ice/[0.04] hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400"
          >
            <ChevronRightIcon
              className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${group.collapsed ? "" : "rotate-90"}`}
            />
            <span className="min-w-0 flex-1 truncate font-medium">{group.name}</span>
            {group.collapsed && alert && (
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />
            )}
            <span className="shrink-0 text-[11px] text-ice/35 tabular-nums group-hover/head:invisible">
              {items.length}
            </span>
          </button>
        )}
        {!editing && (
          <button
            type="button"
            aria-label={t.more}
            title={t.more}
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
            className={`absolute top-0.5 right-1 grid size-6 cursor-pointer place-items-center rounded-md border-0 bg-navy-900 text-ice/55 hover:text-ice focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-electric-400 ${menu ? "opacity-100" : "opacity-0 group-hover/head:opacity-100"}`}
          >
            <MoreIcon className="size-3.5" />
          </button>
        )}
        {menu && (
          <div className="lenz-chat-in absolute top-7 right-1 z-30 flex w-44 flex-col rounded-lg border border-navy-800 bg-navy-900 p-1 shadow-2xl">
            <button
              type="button"
              className={option}
              onClick={() => {
                setMenu(false);
                useChatStore.getState().setEditingGroup(group.id);
              }}
            >
              <EditIcon />
              {t.renameGroup}
            </button>
            <button
              type="button"
              className={`${option} hover:text-err`}
              onClick={() => {
                setMenu(false);
                deleteGroup(group.id);
              }}
            >
              <TrashIcon />
              {t.deleteGroup}
            </button>
          </div>
        )}
      </div>
      {!group.collapsed &&
        (items.length > 0 ? (
          <div className="ml-2.5 border-navy-800 border-l pl-1">
            <ListGroup title={null} items={items} sessions={sessions} snippets={snippets} />
          </div>
        ) : (
          <p className="m-0 py-1 pl-6 text-[11px] text-ice/30">{t.groupEmpty}</p>
        ))}
    </section>
  );
}

/**
 * A la izquierda de cada conversación: una rueda girando si Claude trabaja, un punto ámbar que
 * late si espera tu confirmación, un check verde si terminó sin que la vieras; si no, el globo.
 */
function StateGlyph({
  state,
  attention,
  label,
}: {
  state: AgentState | null;
  attention: "done" | "needs" | null;
  label: string;
}) {
  const box = "grid size-4 shrink-0 place-items-center";
  if (state === "working") {
    return (
      <span role="img" aria-label={label} className={box}>
        <SpinnerIcon className="size-3.5 animate-spin text-electric-400 motion-reduce:animate-none" />
      </span>
    );
  }
  if (state === "needsInput") {
    return (
      <span role="img" aria-label={label} className={box}>
        <span className="lenz-pulse size-2 rounded-full bg-warn shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-warn)_20%,transparent)]" />
      </span>
    );
  }
  if (attention === "done") {
    return (
      <span role="img" aria-label={label} className={box}>
        <DoneIcon className="size-3.5 text-ok" />
      </span>
    );
  }
  return (
    <span aria-hidden className={box}>
      <ConversationIcon className="size-3.5 text-ice/30" />
    </span>
  );
}

/** Pone o saca una conversación de una lista de los ajustes (fijadas, archivadas). */
function setInList(key: "chatPinned" | "chatArchived", id: string, on: boolean) {
  const list = useSettingsStore.getState().settings[key].filter((x) => x !== id);
  useSettingsStore.getState().update({ [key]: on ? [id, ...list] : list });
}

/** Una conversación de la lista, con su menú (clic derecho o ⋯): renombrar, fijar, archivar. */
function ListItem({
  conversation: c,
  state,
  attention,
  active,
  snippet,
}: {
  conversation: ChatConversation;
  state: AgentState | null;
  /** Para revisar: terminó sin que la vieras, o te necesita. */
  attention: "done" | "needs" | null;
  active: boolean;
  /** Buscando: el pedazo de mensaje donde aparece. */
  snippet: string | undefined;
}) {
  const t = useT();
  const ct = t.chat;
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const pinned = useSettingsStore((s) => s.settings.chatPinned.includes(c.id));
  const archived = useSettingsStore((s) => s.settings.chatArchived.includes(c.id));
  const groups = useSettingsStore((s) => s.settings.chatGroups);
  const myGroup = useSettingsStore((s) => s.settings.chatGroupOf[c.id]);
  const ref = useRef<HTMLLIElement>(null);

  // El menú se cierra al hacer clic afuera o con Esc.
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      ) {
        setMenu(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  const rename = (name: string) => {
    setRenaming(false);
    const titles = { ...useSettingsStore.getState().settings.chatTitles };
    // Vacío vuelve al nombre de Claude.
    if (name.trim()) titles[c.id] = name.trim();
    else delete titles[c.id];
    useSettingsStore.getState().update({ chatTitles: titles });
  };

  const option = (label: string, icon: ReactNode, run: () => void) => (
    <button
      type="button"
      onClick={() => {
        setMenu(false);
        run();
      }}
      className="flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-caption text-ice/80 hover:bg-ice/[0.07] hover:text-ice [&>svg]:size-3.5 [&>svg]:text-ice/50"
    >
      {icon}
      {label}
    </button>
  );

  return (
    <li ref={ref} className="group/item relative">
      {renaming ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: se acaba de pedir renombrar.
          autoFocus
          defaultValue={c.title}
          aria-label={ct.renameLabel}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => rename(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") rename(e.currentTarget.value);
            if (e.key === "Escape") {
              e.stopPropagation();
              setRenaming(false);
            }
          }}
          className="my-0.5 h-8 w-full rounded-md border border-electric-400/50 bg-navy-900 px-2.5 text-body text-ice outline-none"
        />
      ) : (
        <button
          type="button"
          aria-current={active ? "true" : undefined}
          onClick={() => void useChatStore.getState().select(c.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu(true);
          }}
          className={`relative flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border-0 py-[7px] pr-2 pl-2.5 text-left transition-colors focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400 motion-reduce:transition-none ${active ? "bg-electric-400/[0.12] text-ice" : attention === "done" ? "lenz-chat-in bg-ok/[0.08] text-ice hover:bg-ok/[0.13]" : attention === "needs" ? "lenz-chat-in bg-warn/[0.08] text-ice hover:bg-warn/[0.13]" : "bg-transparent text-ice/80 hover:bg-ice/[0.05] hover:text-ice"}`}
        >
          {(active || attention) && (
            <span
              aria-hidden
              className={`absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full ${active ? "bg-electric-400" : attention === "done" ? "bg-ok" : "bg-warn"}`}
            />
          )}
          <span className="flex min-w-0 items-center gap-2.5">
            <StateGlyph
              state={state}
              attention={attention}
              label={attention === "done" ? ct.review : state ? t.board.agentStates[state] : ""}
            />
            {pinned && <PinIcon aria-hidden className="size-3 shrink-0 text-electric-400" />}
            <span
              className={`min-w-0 flex-1 truncate text-body ${attention ? "font-semibold" : ""}`}
            >
              {c.title}
            </span>
          </span>
          {snippet && (
            <span className="min-w-0 truncate text-caption text-ice/50 italic">{snippet}</span>
          )}
        </button>
      )}
      {!renaming && (
        <button
          type="button"
          aria-label={ct.more}
          title={ct.more}
          aria-expanded={menu}
          onClick={() => setMenu((v) => !v)}
          className={`absolute top-1 right-1 grid size-6 cursor-pointer place-items-center rounded-md border-0 bg-navy-900 text-ice/55 hover:text-ice focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-electric-400 ${menu ? "opacity-100" : "opacity-0 group-hover/item:opacity-100"}`}
        >
          <MoreIcon className="size-3.5" />
        </button>
      )}
      {menu && (
        <div className="lenz-chat-in absolute top-8 right-1 z-30 flex w-48 flex-col rounded-lg border border-navy-800 bg-navy-900 p-1 shadow-2xl">
          {option(ct.rename, <EditIcon />, () => setRenaming(true))}
          {option(pinned ? ct.unpin : ct.pin, <PinIcon />, () => {
            setInList("chatPinned", c.id, !pinned);
            if (!pinned) setInList("chatArchived", c.id, false);
          })}
          {option(archived ? ct.unarchive : ct.archive, <ArchiveIcon />, () => {
            setInList("chatArchived", c.id, !archived);
            if (!archived) setInList("chatPinned", c.id, false);
          })}
          <div className="my-1 h-px bg-navy-800" />
          <p className="m-0 px-2 pt-0.5 pb-1 text-[10.5px] text-ice/40 uppercase tracking-[0.08em]">
            {ct.moveTo}
          </p>
          {groups
            .filter((g) => g.id !== myGroup)
            .map((g) => (
              <Fragment key={g.id}>
                {option(g.name || ct.newGroup, <NewFolderIcon />, () => moveToGroup(c.id, g.id))}
              </Fragment>
            ))}
          {option(ct.newGroup, <PlusIcon />, () => createGroup(ct.newGroup, c.id))}
          {myGroup && option(ct.noGroup, <CloseIcon />, () => moveToGroup(c.id, null))}
        </div>
      )}
    </li>
  );
}

/** Abajo del todo al llegar mensajes, salvo que se haya subido a leer. */
function useStickToBottom(messages: unknown, state: unknown, resetKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [away, setAway] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se reacomoda cuando cambian los mensajes.
  useEffect(() => {
    const el = ref.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, state]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: al cambiar de conversación se vuelve abajo.
  useEffect(() => {
    atBottom.current = true;
    setAway(false);
  }, [resetKey]);
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAway(!atBottom.current);
  };
  const toBottom = () => {
    const el = ref.current;
    if (!el) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };
  return { ref, onScroll, away, toBottom };
}

function Conversation({
  conversation,
  id,
  cwd,
  live,
  initialFind,
}: {
  conversation: ChatConversation | null;
  id: string;
  cwd: string;
  live: SessionInfo | undefined;
  /** Lo buscado en la lista al abrirla: se resalta en la conversación. */
  initialFind: string;
}) {
  const t = useT();
  const c = t.chat;
  const { entries, truncated, loading, error, fresh } = useChatStore();
  const items = useMemo(() => buildItems(entries, (uuid) => !!fresh[uuid]), [entries, fresh]);
  const outbox = useChatStore((s) => s.outbox);
  const lastSent = useChatStore((s) => s.lastSent);
  // Re-render un rato después de enviar, para dejar de suponer que Claude trabaja.
  const [, setTick] = useState(0);
  useEffect(() => {
    const left = lastSent + ASSUME_WORKING_MS - Date.now();
    if (left <= 0) return;
    const timer = window.setTimeout(() => setTick((n) => n + 1), left);
    return () => window.clearTimeout(timer);
  }, [lastSent]);
  // Recién enviado, Claude ya está con eso aunque su hook todavía no lo haya avisado; y si lo
  // último es el mensaje del usuario, todavía no respondió.
  const lastIsUser = items[items.length - 1]?.kind === "user";
  const assumeWorking =
    !!live &&
    live.agentState !== "needsInput" &&
    (outbox.length > 0 || (lastIsUser && Date.now() - lastSent < ASSUME_WORKING_MS));
  const state = assumeWorking ? "working" : (live?.agentState ?? null);
  const scroll = useStickToBottom(items, `${state}-${outbox.length}`, id);

  // Buscar dentro de la conversación (Mod+F o la lupa). Si se llegó buscando en la lista, ya
  // viene con eso.
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const startFind = useRef(initialFind);
  startFind.current = initialFind;
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al abrir otra conversación.
  useEffect(() => {
    const q = startFind.current.length >= 2 ? startFind.current : "";
    setFindQuery(q);
    setFindOpen(!!q);
  }, [id]);
  const findBinding = useSettingsStore((st) => bindingFor(st.settings.shortcuts, "chatFind"));
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!matches(e, findBinding)) return;
      e.preventDefault();
      setFindOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [findBinding]);
  const find = useFindInThread(scroll.ref, findOpen ? findQuery : "", items);
  // La herramienta en curso: la que avisó el hook (llega antes) o la que quedó sin resultado.
  const running: ToolCall | null = live?.tool
    ? { id: `hook-${live.tool.name}-${live.tool.input.length}`, ...live.tool, result: null }
    : waitingCall(items);
  const asking = state === "needsInput" && live ? running : null;
  const [opening, setOpening] = useState(false);
  const busy = state === "working" || state === "needsInput";

  // La cola: cuando Claude queda libre, sale el siguiente mensaje.
  const queued = useChatStore((s) => s.queue.length);
  const liveId = live?.id;
  useEffect(() => {
    if (!liveId || queued === 0 || busy || outbox.length > 0) return;
    const text = useChatStore.getState().dequeue();
    if (!text) return;
    useChatStore.getState().sent(text);
    void sendToSession(liveId, text);
  }, [liveId, queued, busy, outbox.length]);

  // Verla en el chat cuenta como vista (se va el aviso de "terminó" y el número de la vista).
  useEffect(() => {
    if (liveId && state) useSessionsStore.getState().markSeen(liveId);
  }, [liveId, state]);

  // El último mensaje del usuario se puede reintentar o editar (con Claude libre).
  const lastUser =
    live && !busy ? [...items].reverse().find((item) => item.kind === "user") : undefined;
  const retry = (text: string) => {
    if (!liveId) return;
    useChatStore.getState().sent(text);
    void sendToSession(liveId, text);
  };

  // Ver en el lienzo: su terminal pasa a tener nodo, ampliado. Si la conversación está cerrada,
  // se reanuda en una terminal nueva (ya con nodo).
  const openTerminal = async () => {
    let sessionId = live?.id;
    if (!sessionId) {
      setOpening(true);
      sessionId = (await resumeConversation(conversation, id, cwd, false))?.id;
      setOpening(false);
    }
    if (!sessionId) return;
    useWorkspaceStore.getState().showOnCanvas(sessionId);
    const canvas = useCanvasStore.getState();
    await canvas.restore();
    useCanvasStore.getState().syncSessions(useSessionsStore.getState().sessions);
    if (useCanvasStore.getState().nodes.some((n) => n.id === sessionId)) {
      useCanvasStore.getState().setFocus(sessionId);
    }
    useWorkspaceStore.getState().setView("canvas");
  };

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-3 border-navy-800/80 border-b bg-navy-950/60 px-5 backdrop-blur">
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <h2 className="m-0 min-w-0 truncate font-semibold text-[14px] text-ice leading-tight">
            {conversation?.title ?? id}
          </h2>
          <HeaderChips conversation={conversation} />
        </div>
        <PlanUsage account={conversation?.account ?? null} />
        <button
          type="button"
          aria-label={c.find}
          title={c.find}
          aria-pressed={findOpen}
          onClick={() => setFindOpen((v) => !v)}
          className={`grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border border-navy-800 transition-colors hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 motion-reduce:transition-none ${findOpen ? "bg-electric-400/15 text-electric-400" : "bg-navy-900/70 text-ice/60"}`}
        >
          <SearchIcon className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={opening || !hasBackend()}
          onClick={() => void openTerminal()}
          className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-navy-800 bg-navy-900/70 px-2.5 text-caption text-ice/70 transition-colors hover:border-ice/20 hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 disabled:opacity-50 motion-reduce:transition-none"
        >
          <CanvasIcon className="size-3.5" />
          {opening ? c.openingTerminal : c.openTerminal}
        </button>
      </header>
      {findOpen && (
        <FindBar
          query={findQuery}
          onQuery={setFindQuery}
          count={find.count}
          index={find.index}
          onStep={find.step}
          onClose={() => {
            setFindOpen(false);
            setFindQuery("");
          }}
        />
      )}
      <div
        ref={scroll.ref}
        onScroll={scroll.onScroll}
        className="lenz-scroll min-h-0 flex-1 overflow-y-auto"
      >
        <div className={`${COLUMN} flex flex-col gap-7 px-6 pt-6 pb-10`}>
          {truncated && <p className="m-0 text-center text-caption text-ice/40">{c.older}</p>}
          {loading && outbox.length === 0 && (
            <p className="m-0 text-center text-caption text-ice/50">{c.loading}</p>
          )}
          {error && <p className="m-0 text-caption text-err">{c.failed(error)}</p>}
          {items.map((item) => (
            <Item
              key={item.key}
              item={item}
              actions={
                item === lastUser && item.kind === "user" && outbox.length === 0 ? (
                  <MessageActions
                    onRetry={() => retry(item.text)}
                    onEdit={() => useChatStore.getState().editDraft(item.text)}
                  />
                ) : null
              }
            />
          ))}
          {outbox.map((m) => (
            <Item
              key={`sent-${m.at}`}
              item={{ kind: "user", key: `sent-${m.at}`, text: m.text, images: 0, time: null }}
            />
          ))}
          {state === "working" && <Activity call={running} />}
          {state === "needsInput" && live && asking && (
            <AskCard key={asking.id} call={asking} session={live} onTerminal={openTerminal} />
          )}
          {state === "needsInput" && !asking && (
            <div className="flex items-center gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] px-3.5 py-2.5">
              <p className="m-0 min-w-0 flex-1 text-body text-ice/85" aria-live="polite">
                {c.needsInput}
              </p>
              <Button variant="ghost" onClick={() => void openTerminal()}>
                {c.openTerminal}
              </Button>
            </div>
          )}
        </div>
      </div>
      {scroll.away && (
        <button
          type="button"
          aria-label={c.toBottom}
          title={c.toBottom}
          onClick={scroll.toBottom}
          className="absolute bottom-[104px] left-1/2 grid size-8 -translate-x-1/2 cursor-pointer place-items-center rounded-full border border-navy-800 bg-navy-900 text-ice/70 shadow-lg hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
        >
          <ArrowDownIcon className="size-4" />
        </button>
      )}
      {live ? (
        <LiveComposer session={live} conversation={conversation} busy={busy} />
      ) : (
        <ResumeBar conversation={conversation} id={id} cwd={cwd} />
      )}
    </>
  );
}

/** El texto visible (los bloques plegados no) donde aparece `query`, resaltado con la API de
 * resaltados de CSS; `step` va a la siguiente o la anterior. Empieza por la más reciente. */
function useFindInThread(
  container: React.RefObject<HTMLDivElement | null>,
  query: string,
  version: unknown,
) {
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const supported = typeof CSS !== "undefined" && "highlights" in CSS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a buscar cuando cambian los mensajes (`version`).
  useEffect(() => {
    const root = container.current;
    const q = query.trim().toLocaleLowerCase();
    if (!supported) return;
    if (!root || q.length < 2) {
      CSS.highlights.delete("lenz-find");
      setRanges([]);
      return;
    }
    const found: Range[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      const folded = el?.closest("details");
      if (folded && !folded.open && !el?.closest("summary")) continue;
      const text = node.textContent?.toLocaleLowerCase() ?? "";
      for (let at = text.indexOf(q); at >= 0; at = text.indexOf(q, at + q.length)) {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + q.length);
        found.push(range);
      }
    }
    CSS.highlights.set("lenz-find", new Highlight(...found));
    setRanges(found);
    setIndex((i) => (found.length === 0 ? 0 : Math.min(i, found.length - 1)));
    return () => {
      CSS.highlights.delete("lenz-find");
    };
  }, [query, version, supported]);
  // Al cambiar lo buscado, se empieza por la más reciente (abajo).
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo cuando cambia lo buscado.
  useEffect(() => {
    setIndex(Number.MAX_SAFE_INTEGER);
  }, [query]);
  const current = ranges.length > 0 ? Math.min(index, ranges.length - 1) : -1;
  const range = current >= 0 ? ranges[current] : undefined;
  useEffect(() => {
    if (!supported) return;
    if (!range) {
      CSS.highlights.delete("lenz-find-current");
      return;
    }
    CSS.highlights.set("lenz-find-current", new Highlight(range));
    range.startContainer.parentElement?.scrollIntoView({
      block: "center",
      behavior: reducedMotion() ? "auto" : "smooth",
    });
    return () => {
      CSS.highlights.delete("lenz-find-current");
    };
  }, [range, supported]);
  const step = (by: 1 | -1) => {
    if (ranges.length === 0) return;
    setIndex((current + by + ranges.length) % ranges.length);
  };
  return { count: ranges.length, index: current, step };
}

/** La barra de buscar en la conversación, flotando bajo el encabezado. */
function FindBar({
  query,
  onQuery,
  count,
  index,
  onStep,
  onClose,
}: {
  query: string;
  onQuery: (query: string) => void;
  count: number;
  index: number;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}) {
  const t = useT().chat;
  const nav =
    "grid size-6 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-ice/55 hover:bg-ice/[0.08] hover:text-ice disabled:opacity-30";
  return (
    <div className="lenz-chat-in absolute top-14 right-5 z-20 flex items-center gap-1 rounded-xl border border-navy-800 bg-navy-900 py-1 pr-1 pl-2.5 shadow-2xl">
      <SearchIcon className="size-3.5 shrink-0 text-ice/40" />
      <input
        // biome-ignore lint/a11y/noAutofocus: se acaba de abrir para escribir lo que se busca.
        autoFocus
        value={query}
        placeholder={t.find}
        aria-label={t.find}
        onChange={(e) => onQuery(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onStep(e.shiftKey ? 1 : -1);
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="w-48 border-0 bg-transparent text-caption text-ice outline-none placeholder:text-ice/35"
      />
      <span className="min-w-12 text-right text-[11px] text-ice/45 tabular-nums">
        {query.trim().length >= 2 ? t.findCount(count === 0 ? 0 : index + 1, count) : ""}
      </span>
      <button
        type="button"
        aria-label={t.findPrevious}
        title={t.findPrevious}
        disabled={count === 0}
        onClick={() => onStep(-1)}
        className={nav}
      >
        <ArrowUpIcon className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={t.findNext}
        title={t.findNext}
        disabled={count === 0}
        onClick={() => onStep(1)}
        className={nav}
      >
        <ArrowDownIcon className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={t.findClose}
        title={t.findClose}
        onClick={onClose}
        className={nav}
      >
        <CloseIcon className="size-3.5" />
      </button>
    </div>
  );
}

/** Reanuda una conversación cerrada (`claude --resume`) en una terminal nueva del proyecto. */
async function resumeConversation(
  conversation: ChatConversation | null,
  id: string,
  cwd: string,
  chatOnly: boolean,
): Promise<SessionInfo | null> {
  const account = conversation?.account;
  const env: [string, string][] | undefined =
    account && !isDefaultAccount(account) ? [["CLAUDE_CONFIG_DIR", account]] : undefined;
  return useSessionsStore
    .getState()
    .create(
      { command: ["claude", "--resume", id], env, title: conversation?.title },
      cwd,
      undefined,
      { chatOnly },
    );
}

const chipClass =
  "flex min-w-0 items-center gap-1 text-[11px] text-ice/45 [&>svg]:size-3 [&>svg]:shrink-0";

/** Debajo del título: modelo, cuenta, rama de git y contexto de la conversación. */
function HeaderChips({ conversation }: { conversation: ChatConversation | null }) {
  const t = useT();
  const c = t.chat;
  const meta = useChatStore((s) => s.meta);
  const accounts = useClaudeAccounts();
  const account =
    conversation && accounts.length > 1
      ? accounts.find((a) => sameDir(a.id, conversation.account))
      : undefined;
  if (!meta.model && !account && !meta.gitBranch && !meta.contextTokens) return null;
  return (
    <div className="flex min-w-0 items-center gap-3 pt-0.5">
      {meta.model && (
        <span className={chipClass} title={c.modelTitle}>
          <ProviderLogo provider="claude" size={11} />
          <span className="truncate">{modelLabel(meta.model)}</span>
        </span>
      )}
      {account && (
        <span className={chipClass} title={c.accountTitle}>
          <AccountIcon />
          <span className="truncate">{account.name ?? t.board.work.mainAccount}</span>
        </span>
      )}
      {meta.gitBranch && (
        <span className={chipClass} title={c.branchTitle}>
          <GitIcon />
          <span className="max-w-[180px] truncate font-mono">{meta.gitBranch}</span>
        </span>
      )}
      {meta.contextTokens ? (
        <span className={chipClass} title={c.contextTitle}>
          <ContextIcon />
          <span className="truncate tabular-nums">
            {c.contextTokens(shortTokens(meta.contextTokens))}
          </span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * Cuánto lleva usado del plan de Claude la cuenta `account` (la de la conversación; sin ella, la
 * principal): la ventana de 5 horas y la semanal, con una barrita que cambia de color al acercarse
 * al límite. Sale de la línea de estado de Claude Code (`claude_limits`).
 */
function PlanUsage({ account }: { account: string | null }) {
  const t = useT().chat;
  const language = useSettingsStore((s) => s.settings.language);
  useUsagePolling();
  const accounts = useUsageStore((s) => s.limits?.accounts);
  const limits =
    (account ? accounts?.find((a) => sameDir(a.id, account)) : undefined) ?? accounts?.[0];
  if (!limits?.connected) return null;
  const windows = [
    [t.usage5h, limits.fiveHour],
    [t.usageWeek, limits.sevenDay],
  ] as const;
  const shown = windows.filter((w): w is readonly [string, LimitWindow] => !!w[1]);
  if (shown.length === 0) return null;
  const when = (ms: number | null) =>
    ms
      ? new Date(ms).toLocaleString(language, {
          weekday: ms - Date.now() > 86_400_000 ? "short" : undefined,
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
  return (
    <div className="hidden shrink-0 items-center gap-3 lg:flex">
      {shown.map(([label, w]) => {
        const pct = Math.round(w.usedPercent);
        const reset = when(w.resetsAtMs);
        return (
          <span
            key={label}
            title={t.usageTitle(label, pct, reset)}
            className="flex items-center gap-1.5 text-[11px] text-ice/50"
          >
            <span>{label}</span>
            <span className="h-1 w-10 overflow-hidden rounded-full bg-ice/10">
              <span
                className="block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${Math.min(100, pct)}%`, background: levelColor(pct) }}
              />
            </span>
            <span className="tabular-nums text-ice/70">{pct}%</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Claude pide permiso para una herramienta (o hace una pregunta): se responde con botones, que
 * mandan a su terminal la tecla de la opción (1, 2…) o Esc para rechazar.
 */
function AskCard({
  call,
  session,
  onTerminal,
}: {
  call: ToolCall;
  session: SessionInfo;
  onTerminal: () => void;
}) {
  const t = useT().chat;
  const p = t.permission;
  const [answered, setAnswered] = useState(false);
  const question = call.name === "AskUserQuestion" ? singleQuestion(call.input) : null;
  // Como en el teclado: la opción `index` del menú de Claude (flecha abajo tantas veces) y Enter.
  // Rechazar es Esc. Así no depende de que el menú acepte el número de la opción.
  const choose = async (index: number | "deny") => {
    setAnswered(true);
    if (index === "deny") {
      await writeInput(session.id, "\x1b");
      return;
    }
    for (let i = 0; i < index; i++) {
      await writeInput(session.id, "\x1b[B");
      await sleep(40);
    }
    await writeInput(session.id, "\r");
  };
  // Si Claude vuelve a pedir algo (otra herramienta), los botones se habilitan de nuevo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: se reinicia con cada pedido.
  useEffect(() => setAnswered(false), [call.id, call.input]);
  const summary = question ? question.question : toolSummary(call.name, call.input);
  const button =
    "h-7 cursor-pointer rounded-lg px-3 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:opacity-40 motion-reduce:transition-none";
  const quiet = `${button} border border-navy-800 bg-navy-950/60 text-ice/75 hover:border-ice/20 hover:text-ice`;
  return (
    <div
      className="lenz-chat-in ml-10 flex flex-col gap-2.5 rounded-xl border border-warn/25 bg-warn/[0.05] px-3.5 py-3"
      aria-live="polite"
    >
      <div className="flex min-w-0 items-center gap-2">
        <PermissionIcon className="size-3.5 shrink-0 text-warn" />
        <span className="shrink-0 font-medium text-caption text-ice">
          {question ? p.question : p.title(call.name)}
        </span>
        {answered && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11px] text-ice/45">
            <span aria-hidden className="lenz-pulse size-1.5 rounded-full bg-electric-400" />
            {p.sent}
          </span>
        )}
      </div>
      {summary && (
        <p
          className={`m-0 min-w-0 break-words ${question ? "text-body text-ice" : "truncate rounded-md bg-navy-950/70 px-2.5 py-1.5 font-mono text-[11.5px] text-ice/70"}`}
          title={question ? undefined : summary}
        >
          {summary}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {question ? (
          question.options.map((label, i) => (
            <button
              key={label}
              type="button"
              disabled={answered}
              onClick={() => void choose(i)}
              className={quiet}
            >
              {label}
            </button>
          ))
        ) : (
          <>
            <button
              type="button"
              disabled={answered}
              onClick={() => void choose(0)}
              className={`${button} border-0 bg-electric-600 text-white hover:bg-electric-400`}
            >
              {p.allow}
            </button>
            <button
              type="button"
              disabled={answered}
              onClick={() => void choose(1)}
              className={quiet}
            >
              {p.always}
            </button>
            <button
              type="button"
              disabled={answered}
              onClick={() => void choose("deny")}
              className={`${button} border border-transparent bg-transparent text-ice/55 hover:border-err/30 hover:text-err`}
            >
              {p.deny}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onTerminal}
          className="ml-auto cursor-pointer border-0 bg-transparent text-[11px] text-ice/40 underline-offset-2 hover:text-ice hover:underline"
        >
          {question ? p.other : t.openTerminal}
        </button>
      </div>
    </div>
  );
}

/** El logo de Claude en un círculo: marca las respuestas del agente. */
function Avatar() {
  return (
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full border border-navy-800 bg-navy-900"
    >
      <ProviderLogo provider="claude" size={14} />
    </span>
  );
}

/** "Claude está trabajando" con tres puntos (quietos si se pidió menos movimiento). */
function Typing({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <Avatar />
      <span className="flex items-center gap-2 text-caption text-ice/55">
        <span aria-hidden className="lenz-typing flex gap-1">
          <span />
          <span />
          <span />
        </span>
        {label}
      </span>
    </div>
  );
}

/**
 * Qué está haciendo Claude ahora ("Ejecutando npm test · 12 s", "Usando la skill pdf",
 * "Pensando…"), con el tiempo que lleva en eso: así no parece trabado.
 */
function Activity({ call }: { call: ToolCall | null }) {
  const a = useT().chat.activity;
  const activity = call ? toolActivity(call.name, call.input) : null;
  const key = activity ? `${activity.kind}|${activity.detail}` : "think";
  const since = useRef({ key, at: Date.now() });
  if (since.current.key !== key) since.current = { key, at: Date.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.floor((Date.now() - since.current.at) / 1000);
  const label =
    !activity || activity.kind === "think" ? a.think : a[activity.kind](activity.detail);
  return (
    <div className="flex min-w-0 items-center gap-3" aria-live="polite">
      <Avatar />
      <span className="flex min-w-0 items-center gap-2 text-caption text-ice/60">
        <span aria-hidden className="lenz-typing flex shrink-0 gap-1">
          <span />
          <span />
          <span />
        </span>
        <span key={key} className="lenz-chat-in min-w-0 truncate">
          {label}
        </span>
        {seconds >= 3 && (
          <span className="shrink-0 text-ice/35 tabular-nums">{a.seconds(seconds)}</span>
        )}
      </span>
    </div>
  );
}

/** Debajo del último mensaje del usuario (al pasar el mouse): reintentar o editar. */
function MessageActions({ onRetry, onEdit }: { onRetry: () => void; onEdit: () => void }) {
  const t = useT().chat;
  const action =
    "flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] text-ice/45 hover:bg-ice/[0.07] hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 [&>svg]:size-3";
  return (
    <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100 motion-reduce:transition-none">
      <button type="button" onClick={onRetry} className={action}>
        <ResetIcon />
        {t.retry}
      </button>
      <button type="button" onClick={onEdit} className={action}>
        <EditIcon />
        {t.edit}
      </button>
    </div>
  );
}

function Item({ item, actions = null }: { item: ChatItem; actions?: ReactNode }) {
  const t = useT().chat;
  if (item.kind === "output") {
    return (
      <pre
        className={`lenz-scroll m-0 ml-10 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-navy-800 bg-navy-975/80 px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed ${item.error ? "text-err" : "text-ice/70"}`}
      >
        {item.text}
      </pre>
    );
  }
  if (item.kind === "user") {
    const bubble = (
      <div className="flex justify-end pl-16">
        <div className="whitespace-pre-wrap break-words rounded-[18px] rounded-br-md border border-navy-800 bg-navy-900 px-4 py-2.5 text-[14px] text-ice leading-relaxed">
          {item.text}
          {item.images > 0 && (
            <span className="mt-1 block text-caption text-ice/50">{t.images(item.images)}</span>
          )}
        </div>
      </div>
    );
    if (!actions) return bubble;
    return (
      <div className="group/msg flex flex-col gap-1">
        {bubble}
        {actions}
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
        {groupParts(item.parts).map((block, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: los bloques de una respuesta solo se agregan al final.
          <Block key={i} block={block} />
        ))}
      </div>
    </div>
  );
}

function Block({ block }: { block: AssistantBlock }) {
  const t = useT().chat;
  if (block.kind === "text") return <Markdown text={block.text} typing={!!block.fresh} />;
  if (block.kind === "thinking") {
    return (
      <details className="group text-caption">
        <summary className="flex w-fit cursor-pointer select-none list-none items-center gap-1 text-ice/45 hover:text-ice/75 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon className="size-3 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          {t.thinking}
        </summary>
        <p className="m-0 mt-1.5 whitespace-pre-wrap border-navy-800 border-l-2 pl-3 text-ice/55 italic leading-relaxed">
          {block.text}
        </p>
      </details>
    );
  }
  return <Tools calls={block.calls} />;
}

/** Cuánto tarda en escribirse una respuesta: según su largo, entre estos dos. */
const TYPE_MIN_MS = 350;
const TYPE_MAX_MS = 2200;
/** Milisegundos por caracter (unas 250 palabras por segundo, un poco más lento que leer de un vistazo). */
const TYPE_MS_PER_CHAR = 3;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Texto de una respuesta en Markdown. Si llegó mientras se miraba (`typing`), se va mostrando de
 * a palabras en un par de segundos, como si se escribiera: Claude Code guarda cada bloque
 * entero y, si no, aparecería de golpe. Con "reducir movimiento", aparece directo.
 */
function Markdown({ text, typing }: { text: string; typing: boolean }) {
  const [shown, setShown] = useState(() => (typing && !reducedMotion() ? 0 : text.length));
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    const from = shownRef.current;
    if (from >= text.length) return;
    const total = Math.min(TYPE_MAX_MS, Math.max(TYPE_MIN_MS, text.length * TYPE_MS_PER_CHAR));
    const start = performance.now() - (from / text.length) * total;
    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      // Unas 30 veces por segundo alcanza, y el Markdown no se arma en cada cuadro.
      if (now - last >= 33) {
        last = now;
        const target = Math.min(text.length, Math.ceil(((now - start) / total) * text.length));
        // Corta en un espacio: se ven palabras enteras, no letras sueltas.
        const space = text.indexOf(" ", target);
        setShown(target >= text.length || space < 0 ? text.length : space);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text]);
  const done = shown >= text.length;
  const html = useMemo(
    () => renderMarkdown(done ? text : text.slice(0, shown)),
    [text, shown, done],
  );
  return (
    <div
      className={`lenz-md lenz-chat-md ${typing ? "lenz-chat-in" : ""}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: el HTML pasa por DOMPurify en renderMarkdown.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Herramientas seguidas: una línea plegable ("3 acciones · Read, Bash") con cada una adentro. */
function Tools({ calls }: { calls: ToolCall[] }) {
  const t = useT().chat;
  const [first] = calls;
  if (calls.length === 1 && first) {
    return (
      <div className="rounded-lg border border-navy-800 bg-navy-975">
        <Tool call={first} />
      </div>
    );
  }
  const running = calls.some((c) => !c.result);
  const errors = calls.filter((c) => c.result?.isError).length;
  const names = toolNames(calls);
  return (
    <details className="group rounded-lg border border-navy-800 bg-navy-975">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 px-3 py-2 text-caption text-ice/60 hover:text-ice/90 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-3 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <span className="shrink-0 font-medium text-ice/80">{t.actions(calls.length)}</span>
        <span className="min-w-0 truncate font-mono text-ice/45">
          {names.slice(0, 4).join(", ")}
          {names.length > 4 ? "…" : ""}
        </span>
        <span className="ml-auto shrink-0">
          <ToolStatus running={running} error={errors > 0} />
        </span>
      </summary>
      <div className="flex flex-col border-navy-800 border-t">
        {calls.map((call) => (
          <Tool key={call.id} call={call} nested />
        ))}
      </div>
    </details>
  );
}

function ToolStatus({ running, error }: { running: boolean; error: boolean }) {
  const t = useT().chat;
  if (running) {
    return (
      <span
        role="img"
        aria-label={t.running}
        className="lenz-pulse block size-1.5 rounded-full bg-electric-400"
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={error ? t.toolError : t.toolOk}
      className={`block size-1.5 rounded-full ${error ? "bg-err" : "bg-ok/70"}`}
    />
  );
}

function Tool({ call, nested = false }: { call: ToolCall; nested?: boolean }) {
  const t = useT().chat;
  const summary = toolSummary(call.name, call.input);
  return (
    <details className={`group/tool ${nested ? "border-navy-800 border-b last:border-b-0" : ""}`}>
      <summary
        className={`flex cursor-pointer select-none list-none items-center gap-2 py-2 pr-3 text-caption hover:bg-ice/[0.03] [&::-webkit-details-marker]:hidden ${nested ? "pl-8" : "pl-3"}`}
      >
        {!nested && (
          <ChevronRightIcon className="size-3 shrink-0 text-ice/50 transition-transform group-open/tool:rotate-90 motion-reduce:transition-none" />
        )}
        <span className="shrink-0 font-medium font-mono text-ice/85">{call.name}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-ice/45">{summary}</span>
        <ToolStatus running={!call.result} error={!!call.result?.isError} />
      </summary>
      <div className={`flex flex-col gap-2 pb-2.5 ${nested ? "pr-3 pl-8" : "px-3"}`}>
        <pre className="lenz-scroll m-0 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md bg-navy-950 p-2.5 font-mono text-[11.5px] text-ice/65 leading-relaxed">
          {prettyJson(call.input)}
        </pre>
        {call.result && (
          <pre
            className={`lenz-scroll m-0 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md bg-navy-950 p-2.5 font-mono text-[11.5px] leading-relaxed ${call.result.isError ? "text-err" : "text-ice/65"}`}
          >
            {call.result.text || t.noOutput}
          </pre>
        )}
      </div>
    </details>
  );
}

function prettyJson(input: string): string {
  try {
    return JSON.stringify(JSON.parse(input), null, 2);
  } catch {
    return input;
  }
}

/** Nombre del archivo de una ruta (para las etiquetas de adjuntos). */
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

/** El mensaje con las rutas de los adjuntos al final, para que Claude los lea. */
function withAttachments(text: string, files: readonly string[], heading: string): string {
  if (files.length === 0) return text;
  const list = files.map((f) => `- ${f}`).join("\n");
  return text ? `${text}\n\n${heading}\n${list}` : `${heading}\n${list}`;
}

/** Pastilla de la barra de la caja (modelo, cuenta): suave, con su ícono, sin borde. */
const pillClass =
  "flex h-7 max-w-[200px] cursor-pointer items-center gap-1.5 rounded-full border-0 bg-ice/[0.05] pr-2 pl-2.5 text-caption text-ice/75 transition-colors hover:bg-ice/[0.1] hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 motion-reduce:transition-none";

/** Lo que se ve en la pastilla: ícono, lo elegido y la flechita. */
const pill = (icon: ReactNode) => (selected: { label: string } | undefined, open: boolean) => (
  <>
    {icon}
    <span className="min-w-0 truncate">{selected?.label}</span>
    <DropdownChevron open={open} />
  </>
);

/**
 * Caja de texto con adjuntos y Enviar. Enter envía y Shift+Enter hace una línea nueva. Los
 * adjuntos (del selector, o una imagen pegada) van como rutas al final del mensaje.
 */
/** Los comandos para la caja: los de Claude y los del usuario (proyecto y cuenta `account`). */
function useSlashCommands(cwd: string, account: string | null): SlashCommand[] {
  const help = useT().chat.commands.help;
  const [user, setUser] = useState<SlashCommand[]>([]);
  useEffect(() => {
    let alive = true;
    void loadUserCommands(cwd, account).then((list) => {
      if (alive) setUser(list);
    });
    return () => {
      alive = false;
    };
  }, [cwd, account]);
  return useMemo(() => {
    const own = new Set(user.map((c) => c.name));
    const claude: SlashCommand[] = CLAUDE_COMMANDS.filter((c) => !own.has(c.name)).map((c) => ({
      name: c.name,
      description: help[c.name] ?? "",
      takesArgs: c.takesArgs,
      source: "claude",
    }));
    return [...claude, ...user];
  }, [user, help]);
}

/** La lista de comandos encima de la caja mientras se escribe `/…`. */
function CommandMenu({
  matches,
  active,
  onPick,
  onHover,
}: {
  matches: SlashCommand[];
  active: number;
  onPick: (command: SlashCommand) => void;
  onHover: (index: number) => void;
}) {
  const t = useT().chat.commands;
  const list = useRef<HTMLUListElement>(null);
  // La elegida con las flechas siempre a la vista.
  // biome-ignore lint/correctness/useExhaustiveDependencies: se mueve cuando cambia la elegida.
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div className="lenz-chat-in absolute right-0 bottom-full left-0 z-20 mb-2 overflow-hidden rounded-xl border border-navy-800 bg-navy-900 shadow-2xl">
      <div className="flex items-center justify-between border-navy-800 border-b px-3 py-1.5">
        <span className="flex items-center gap-1.5 font-medium text-[10.5px] text-ice/45 uppercase tracking-[0.08em]">
          <SlashIcon className="size-3" />
          {t.title}
        </span>
        <span className="text-[10.5px] text-ice/30">{t.hint}</span>
      </div>
      <ul ref={list} className="lenz-scroll m-0 max-h-72 list-none overflow-y-auto p-1">
        {matches.map((command, i) => (
          <li key={command.name}>
            <button
              type="button"
              aria-current={i === active ? "true" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => onHover(i)}
              onClick={() => onPick(command)}
              className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 px-2.5 py-1.5 text-left ${i === active ? "bg-electric-400/15" : "bg-transparent"}`}
            >
              <span className="shrink-0 font-mono text-[12.5px] text-ice">/{command.name}</span>
              <span className="min-w-0 flex-1 truncate text-caption text-ice/50">
                {command.description}
              </span>
              <span className="shrink-0 rounded-full bg-ice/[0.06] px-1.5 py-px text-[10px] text-ice/45">
                {t.sources[command.source]}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ComposerBox({
  onSend,
  disabled = false,
  toolbar,
  docked = true,
  autoFocus = false,
  commands = [],
  seed = null,
  onStop,
  above = null,
}: {
  onSend: (text: string) => Promise<void>;
  disabled?: boolean;
  /** Controles debajo del texto, al lado de adjuntar (modelo, cuenta…). */
  toolbar?: ReactNode;
  /** Pegada abajo (en una conversación) o suelta en el centro (chat nuevo). */
  docked?: boolean;
  autoFocus?: boolean;
  /** Comandos `/` que se ofrecen al escribir una barra al principio. */
  commands?: SlashCommand[];
  /** Texto que se pone en la caja (Editar un mensaje). */
  seed?: { text: string; at: number } | null;
  /** Con Claude trabajando: el botón Detener. */
  onStop?: () => void;
  /** Encima de la caja (la cola de mensajes). */
  above?: ReactNode;
}) {
  const t = useT().chat;
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  // Editar un mensaje: su texto va a la caja, listo para cambiarlo.
  useEffect(() => {
    if (!seed) return;
    setDraft(seed.text);
    const el = textarea.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(seed.text.length, seed.text.length);
  }, [seed]);

  // Archivos arrastrados desde el sistema a la ventana: se adjuntan al soltarlos.
  useEffect(() => {
    let stop: (() => void) | null = null;
    let alive = true;
    void onFileDrop((e) => {
      if (e.type === "drop") {
        setDragging(false);
        setFiles((current) => [...current, ...e.paths.filter((p) => !current.includes(p))]);
      } else setDragging(e.type === "over");
    }).then((unlisten) => {
      if (alive) stop = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuClosed, setMenuClosed] = useState(false);
  const query = slashQuery(draft);
  const matches = query === null || menuClosed ? [] : filterCommands(commands, query, 50);
  const menuOpen = matches.length > 0;
  const active = Math.min(menuIndex, matches.length - 1);
  const [files, setFiles] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const canSend = (!!draft.trim() || files.length > 0) && !sending && !disabled;

  const add = (paths: string[]) =>
    setFiles((current) => [...current, ...paths.filter((p) => !current.includes(p))]);

  const attach = async () => {
    try {
      add(await pickFiles(t.attachTitle));
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    }
  };

  // Una imagen pegada (captura de pantalla) se guarda como archivo y queda adjunta.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = [...e.clipboardData.items].filter((i) => i.type.startsWith("image/"));
    if (images.length === 0) return;
    e.preventDefault();
    for (const item of images) {
      const file = item.getAsFile();
      if (!file) continue;
      const extension = item.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
      void file
        .arrayBuffer()
        .then((buffer) => savePastedImage(new Uint8Array(buffer), extension))
        .then((path) => add([path]))
        .catch(() => showToast(t.pasteFailed));
    }
  };

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setFailed(null);
    try {
      await onSend(withAttachments(draft.trim(), files, t.attached));
      setDraft("");
      setFiles([]);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  };

  /** Completa el comando elegido; si no pide nada más y ya estaba escrito entero, lo envía. */
  const pick = (command: SlashCommand, sendIfDone: boolean) => {
    const full = `/${command.name}`;
    if (sendIfDone && draft === full && !command.takesArgs) {
      void send();
      return;
    }
    setDraft(command.takesArgs ? `${full} ` : full);
    setMenuIndex(0);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const command = matches[active];
    if (menuOpen && command && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setMenuIndex((active + step + matches.length) % matches.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        pick(command, e.key === "Enter");
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMenuClosed(true);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className={docked ? "shrink-0 px-6 pt-2 pb-4" : ""}>
      <div className={`${COLUMN} relative`}>
        {above}
        {menuOpen && (
          <CommandMenu
            matches={matches}
            active={active}
            onHover={setMenuIndex}
            onPick={(command) => pick(command, true)}
          />
        )}
        <div
          className={`relative rounded-2xl border bg-navy-900/90 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.5)] backdrop-blur transition-colors focus-within:border-electric-400/40 motion-reduce:transition-none ${dragging ? "border-electric-400/70 border-dashed" : "border-navy-800"}`}
        >
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-electric-400/10 font-medium text-body text-electric-400">
              <span className="flex items-center gap-2">
                <AttachIcon className="size-4" />
                {t.dropFiles}
              </span>
            </div>
          )}
          {files.length > 0 && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 px-3 pt-3 pb-0">
              {files.map((path) => (
                <li
                  key={path}
                  title={path}
                  className="flex max-w-[240px] items-center gap-1 rounded-md border border-navy-800 bg-navy-950 py-0.5 pr-0.5 pl-2 text-caption text-ice/80"
                >
                  <AttachIcon className="size-3 shrink-0 text-ice/45" />
                  <span className="min-w-0 truncate">{fileName(path)}</span>
                  <button
                    type="button"
                    aria-label={t.removeAttachment(fileName(path))}
                    onClick={() => setFiles((current) => current.filter((p) => p !== path))}
                    className="grid size-5 shrink-0 cursor-pointer place-items-center rounded border-0 bg-transparent text-ice/45 hover:bg-ice/[0.08] hover:text-ice"
                  >
                    <CloseIcon className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <textarea
            ref={textarea}
            value={draft}
            rows={Math.min(10, Math.max(docked ? 1 : 3, draft.split("\n").length))}
            placeholder={t.placeholder}
            aria-label={t.placeholder}
            // biome-ignore lint/a11y/noAutofocus: el chat nuevo abre listo para escribir.
            autoFocus={autoFocus}
            disabled={!hasBackend() || disabled}
            onChange={(e) => {
              setDraft(e.target.value);
              setMenuIndex(0);
              setMenuClosed(false);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="lenz-scroll block w-full resize-none border-0 bg-transparent px-4 pt-3 pb-1 text-[14px] text-ice leading-relaxed outline-none placeholder:text-ice/35 disabled:opacity-50"
          />
          <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
            <button
              type="button"
              aria-label={t.attach}
              title={t.attach}
              disabled={!hasBackend() || disabled}
              onClick={() => void attach()}
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-ice/55 transition-colors hover:bg-ice/[0.08] hover:text-ice focus-visible:outline-1 focus-visible:outline-electric-400 disabled:opacity-40 motion-reduce:transition-none"
            >
              <AttachIcon className="size-4" />
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">{toolbar}</div>
            <span className="hidden whitespace-nowrap text-[11px] text-ice/25 xl:inline">
              {t.keysHint}
            </span>
            {onStop && (
              <button
                type="button"
                aria-label={t.stop}
                title={t.stopTitle}
                onClick={onStop}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full border border-navy-800 bg-navy-950 text-ice/80 transition-colors hover:border-err/50 hover:text-err focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
              >
                <StopIcon className="size-3 fill-current" />
              </button>
            )}
            <button
              type="button"
              aria-label={t.send}
              title={t.send}
              disabled={!canSend}
              onClick={() => void send()}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-electric-600 text-white transition-colors hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:bg-ice/10 disabled:text-ice/30 motion-reduce:transition-none"
            >
              <ArrowUpIcon className="size-4" />
            </button>
          </div>
        </div>
        {failed && <p className="m-0 mt-1.5 px-1 text-caption text-err">{failed}</p>}
      </div>
    </div>
  );
}

const NO_ACCOUNTS: ClaudeAccount[] = [];

/** Las cuentas de Claude Code del equipo (las mismas de la línea de uso). */
function useClaudeAccounts() {
  useUsagePolling();
  return useUsageStore((s) => s.limits?.accounts ?? NO_ACCOUNTS);
}

/** Carpeta comparable: barras `/`, sin barra final, en minúsculas. */
const sameDir = (a: string, b: string) => {
  const norm = (dir: string) => dir.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
};

/**
 * Elegir modelo: primero la familia ("Opus ›") y al lado sus versiones (el más nuevo, Opus 5.6,
 * Opus 5.5…). Se abre hacia arriba, sobre la caja.
 */
function ModelPicker({ value, onChange }: { value: string; onChange: (model: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [family, setFamily] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const families = useMemo(() => claudeFamilies(), []);
  const name = (id: string) =>
    id ? (t.board.work.models[id] ?? modelLabel(id)) : t.chat.modelDefault;
  const familyName = (f: string) => `${f.charAt(0).toUpperCase()}${f.slice(1)}`;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  const row =
    "flex w-full cursor-pointer items-center gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-caption focus-visible:outline-1 focus-visible:outline-electric-400";
  const current = families.find((f) => f.models.includes(value));
  const shown = families.find((f) => f.family === family);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t.chat.model}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setFamily(current?.family ?? null);
        }}
        className={pillClass}
      >
        <ProviderLogo provider="claude" size={13} />
        <span className="min-w-0 truncate">{name(value)}</span>
        <DropdownChevron open={open} />
      </button>
      {open && (
        <div className="lenz-chat-in absolute bottom-full left-0 z-30 mb-2 flex items-end gap-1">
          <div className="flex w-48 flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-2xl">
            <button
              type="button"
              onClick={() => pick("")}
              onMouseEnter={() => setFamily(null)}
              className={`${row} ${value === "" ? "bg-electric-400/15 text-ice" : "bg-transparent text-ice/80 hover:bg-ice/[0.07]"}`}
            >
              <span className="min-w-0 flex-1 truncate">{t.chat.modelDefault}</span>
            </button>
            <div className="my-1 h-px bg-navy-800" />
            {families.map((f) => (
              <button
                key={f.family}
                type="button"
                aria-expanded={family === f.family}
                onClick={() => setFamily(f.family)}
                onMouseEnter={() => setFamily(f.family)}
                className={`${row} ${family === f.family ? "bg-ice/[0.08] text-ice" : "bg-transparent text-ice/80 hover:bg-ice/[0.07]"}`}
              >
                <span className="min-w-0 flex-1 truncate">{familyName(f.family)}</span>
                {current?.family === f.family && (
                  <span className="size-1.5 shrink-0 rounded-full bg-electric-400" aria-hidden />
                )}
                <ChevronRightIcon className="size-3.5 shrink-0 text-ice/40" />
              </button>
            ))}
          </div>
          {shown && (
            <div
              key={shown.family}
              className="lenz-chat-in flex w-52 flex-col rounded-xl border border-navy-800 bg-navy-900 p-1 shadow-2xl"
            >
              <p className="m-0 px-2.5 pt-1 pb-1.5 font-medium text-[10.5px] text-ice/40 uppercase tracking-[0.08em]">
                {familyName(shown.family)}
              </p>
              {shown.models.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => pick(id)}
                  className={`${row} ${value === id ? "bg-electric-400/15 text-ice" : "bg-transparent text-ice/80 hover:bg-ice/[0.07]"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{name(id)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AccountPicker({
  accounts,
  value,
  onChange,
}: {
  accounts: readonly ClaudeAccount[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT();
  return (
    <Dropdown
      label={t.chat.account}
      value={value}
      onChange={onChange}
      options={accounts.map((a) => ({ value: a.id, label: a.name ?? t.board.work.mainAccount }))}
      trigger={pill(<AccountIcon className="size-3.5 shrink-0 text-ice/55" />)}
      className={pillClass}
    />
  );
}

/**
 * La caja de una conversación abierta en una terminal: el modelo se cambia en el momento
 * (`/model`), y se ve con qué cuenta está (no se puede cambiar a mitad de la conversación).
 */
function LiveComposer({
  session,
  conversation,
  busy,
}: {
  session: SessionInfo;
  conversation: ChatConversation | null;
  /** Claude está trabajando o esperando: lo que se envía va a la cola. */
  busy: boolean;
}) {
  const t = useT();
  const [model, setModel] = useState("");
  const commands = useSlashCommands(session.cwd, conversation?.account ?? null);
  const queue = useChatStore((s) => s.queue);
  const seed = useChatStore((s) => s.draftSeed);

  const changeModel = (next: string) => {
    setModel(next);
    if (!next) return;
    void sendToSession(session.id, `/model ${next}`).then(() =>
      showToast(t.chat.modelSet(t.board.work.models[next] ?? modelLabel(next))),
    );
  };

  return (
    <ComposerBox
      commands={commands}
      seed={seed}
      onStop={busy ? () => void writeInput(session.id, "\x1b") : undefined}
      onSend={async (text) => {
        if (busy) {
          useChatStore.getState().enqueue(text);
          return;
        }
        useChatStore.getState().sent(text);
        await sendToSession(session.id, text);
      }}
      above={queue.length > 0 ? <QueueList queue={queue} /> : null}
      toolbar={<ModelPicker value={model} onChange={changeModel} />}
    />
  );
}

/** Los mensajes en cola, encima de la caja: salen de a uno cuando Claude termina. */
function QueueList({ queue }: { queue: { id: number; text: string }[] }) {
  const t = useT().chat;
  return (
    <ul className="m-0 mb-2 flex list-none flex-col gap-1 p-0" aria-label={t.queued}>
      {queue.map((q) => (
        <li
          key={q.id}
          title={t.queueHint}
          className="lenz-chat-in flex items-center gap-2 rounded-xl border border-navy-800 border-dashed bg-navy-900/70 py-1 pr-1 pl-3 text-caption"
        >
          <span className="shrink-0 rounded-full bg-electric-400/15 px-1.5 py-px font-medium text-[10px] text-electric-400 uppercase tracking-wide">
            {t.queued}
          </span>
          <span className="min-w-0 flex-1 truncate text-ice/75">{q.text}</span>
          <button
            type="button"
            aria-label={t.removeQueued}
            title={t.removeQueued}
            onClick={() => useChatStore.getState().dequeue(q.id)}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-ice/45 hover:bg-ice/[0.08] hover:text-ice"
          >
            <CloseIcon className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Chat nuevo: se escribe el primer mensaje y, al enviarlo, se abre Claude en una terminal del
 * proyecto (con el perfil elegido) y se le pasa cuando arrancó. La conversación aparece en la
 * lista apenas Claude la crea.
 */
function NewChat({ cwd }: { cwd: string }) {
  const t = useT().chat;
  const projectName = useSettingsStore(
    (s) => s.settings.projects.find((p) => p.id === s.settings.activeProject)?.name ?? "",
  );
  // El perfil de Claude predeterminado pone el comando; el modelo y la cuenta se eligen aquí.
  const profile: AgentProfile | undefined = useInstalledAgents(true).find(
    (p) => p.provider === "claude",
  );
  const accounts = useClaudeAccounts();
  const [model, setModel] = useState("");
  const [accountId, setAccountId] = useState<string | null>(null);
  const base = profile ? launchSpec(profile) : null;
  const account =
    accounts.find((a) => a.id === accountId) ??
    (base ? profileAccount(base.env, accounts) : undefined) ??
    accounts[0];
  const pending = useChatStore((s) => s.pending);
  const commands = useSlashCommands(cwd, account?.id ?? null);

  const start = async (text: string) => {
    if (!base) return;
    const [command = "claude", ...args] = base.command;
    const session = await useSessionsStore.getState().create(
      {
        ...base,
        command: [command, ...args, ...workArgs("claude", model, "do")],
        env: accountEnv(base.env, account),
        cwd,
      },
      cwd,
      undefined,
      { chatOnly: true },
    );
    if (!session) throw new Error(t.startFailed);
    useChatStore.getState().setPending({ sessionId: session.id, text });
    await waitForAgent(session.id);
    await sleep(START_SETTLE_MS);
    await sendToSession(session.id, text);
    // Si la conversación ya se abrió, `pending` se soltó: no se vuelve a poner.
    const current = useChatStore.getState().pending;
    if (current?.sessionId === session.id) {
      useChatStore.getState().setPending({ ...current, sent: true });
    }
  };

  if (pending) {
    return (
      <div className="lenz-scroll min-h-0 flex-1 overflow-y-auto">
        <div className={`${COLUMN} flex flex-col gap-7 px-6 pt-6`}>
          <Item
            item={{ kind: "user", key: "pending", text: pending.text, images: 0, time: null }}
          />
          <Typing label={pending.sent ? t.working : t.starting} />
        </div>
      </div>
    );
  }

  return (
    <div className="lenz-scroll flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-16">
      <div className="flex w-full max-w-[760px] flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-navy-800 bg-navy-900">
            <ProviderLogo provider="claude" size={22} />
          </span>
          <h2 className="m-0 font-semibold text-[22px] text-ice tracking-[-0.02em]">
            {t.greeting}
          </h2>
          {projectName && <p className="m-0 text-body text-ice/50">{t.inProject(projectName)}</p>}
        </div>
        {!profile ? (
          <p className="m-0 text-body text-ice/60">{t.noClaude}</p>
        ) : (
          <div className="w-full">
            <ComposerBox
              docked={false}
              autoFocus
              commands={commands}
              onSend={start}
              toolbar={
                <>
                  <ModelPicker value={model} onChange={setModel} />
                  {accounts.length > 1 && account && (
                    <AccountPicker accounts={accounts} value={account.id} onChange={setAccountId} />
                  )}
                  <span className="ml-auto">
                    <PlanUsage account={account?.id ?? null} />
                  </span>
                </>
              }
            />
            <p className="m-0 mt-3 text-center text-caption text-ice/40">{t.newChatHint}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Una conversación cerrada: se reanuda en segundo plano (`claude --resume`, sin pestaña). */
function ResumeBar({
  conversation,
  id,
  cwd,
}: {
  conversation: ChatConversation | null;
  id: string;
  cwd: string;
}) {
  const t = useT().chat;
  const [resuming, setResuming] = useState(false);

  // Si la terminal no llega a informar la conversación, se puede volver a intentar.
  useEffect(() => {
    if (!resuming) return;
    const timer = window.setTimeout(() => setResuming(false), RESUME_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [resuming]);

  const resume = async () => {
    setResuming(true);
    const session = await resumeConversation(conversation, id, cwd, true);
    if (!session) setResuming(false);
  };

  return (
    <div className="shrink-0 px-6 pt-2 pb-4">
      <div
        className={`${COLUMN} flex flex-wrap items-center gap-3 rounded-2xl border border-navy-800 bg-navy-900 py-2.5 pr-2.5 pl-4`}
      >
        <p className="m-0 min-w-0 flex-1 text-caption text-ice/55 leading-relaxed">
          {resuming ? t.resuming : t.resumeHint}
        </p>
        <Button disabled={resuming || !hasBackend()} onClick={() => void resume()}>
          {t.resume}
        </Button>
      </div>
    </div>
  );
}
