import { create } from "zustand";
import {
  type AgentState,
  type AgentTool,
  closeSession,
  createSession,
  type LaunchSpec,
  listSessions,
  type PlanItem,
  renameSession,
  type SessionInfo,
} from "@/lib/ipc";
import { shellLaunch } from "@/terminal/shells";
import { useCommandsStore } from "./commands-store";
import { useSettingsStore } from "./settings-store";
import { useWorkspaceStore } from "./workspace-store";

type LoadStatus = "idle" | "loading" | "ready" | "error";

type SessionsState = {
  sessions: SessionInfo[];
  status: LoadStatus;
  error: string | null;
  /** Trae las sesiones vivas del daemon. */
  load: () => Promise<void>;
  /**
   * Abre una sesión nueva en el daemon (la shell, o el agente de `launch`) y la agrega a la copia
   * local. `cwd` es la carpeta donde arranca si `launch` no trae la suya. `size`: columnas y
   * filas con que nace el PTY, si ya se sabe dónde se va a ver (p. ej. un nodo del lienzo).
   */
  create: (
    launch?: LaunchSpec,
    cwd?: string | null,
    size?: { cols: number; rows: number },
    options?: { chatOnly?: boolean },
  ) => Promise<SessionInfo | null>;
  /** Cambia el nombre visible (lo guarda el daemon). */
  rename: (sessionId: string, title: string) => Promise<void>;
  /** Termina el proceso de la sesión y la quita. */
  close: (sessionId: string) => Promise<void>;
  /**
   * Reanuda la conversación de Claude de una sesión dormida o terminada (`claude --resume`, en
   * su carpeta y con su nombre) en una sesión nueva, que la reemplaza. Con el mismo cambio de
   * estado entra la nueva, sale la vieja y se anota en `replacedBy`: así el lienzo pasa el nodo
   * a la sesión nueva en su lugar, en vez de crear otro y borrar el viejo. `size`: columnas y
   * filas con que nace, si ya se sabe dónde se va a ver (como en `create`).
   */
  resume: (old: SessionInfo, size?: { cols: number; rows: number }) => Promise<SessionInfo | null>;
  /** Sesión vieja → la que la reemplazó al reanudarla. */
  replacedBy: Record<string, string>;
  markExited: (sessionId: string, code: number | null) => void;
  /** Lo que informaron los hooks; `conversation` y `plan` en `null` dejan lo que había. */
  setAgentState: (
    sessionId: string,
    state: AgentState | null,
    agent: string | null,
    conversation?: string | null,
    plan?: PlanItem[] | null,
    tool?: AgentTool | null,
  ) => void;
  /**
   * Agentes que terminaron su turno sin que el usuario mirara su pestaña: el punto verde del
   * rail de proyectos. Se borra al mirar la pestaña o cuando el agente vuelve a trabajar.
   */
  doneUnseen: Record<string, true>;
  /** El agente terminó mientras el usuario miraba otra cosa. */
  markDoneUnseen: (sessionId: string) => void;
  /** El usuario miró la pestaña: ya no hay nada nuevo que avisar. */
  markSeen: (sessionId: string) => void;
  /** Título que puso el programa de cada sesión (OSC 0/2), tal cual llegó. */
  programTitles: Record<string, string>;
  setProgramTitle: (sessionId: string, title: string) => void;
};

// Tamaño inicial del PTY; la terminal lo ajusta al tamaño real de su vista al montarse.
const INITIAL_COLS = 100;
const INITIAL_ROWS = 30;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const without = (map: Record<string, true>, key: string): Record<string, true> => {
  if (!map[key]) return map;
  const { [key]: _, ...rest } = map;
  return rest;
};

/** Sesiones de terminal: una copia del daemon, nunca la fuente de la verdad. */
export const useSessionsStore = create<SessionsState>((set, get) => ({
  sessions: [],
  replacedBy: {},
  programTitles: {},
  doneUnseen: {},
  status: "idle",
  error: null,

  load: async () => {
    set({ status: "loading", error: null });
    try {
      set({ sessions: await listSessions(), status: "ready" });
    } catch (error) {
      set({ status: "error", error: message(error) });
    }
  },

  create: async (launch, cwd, size, options) => {
    try {
      // Sin agente, la shell elegida en Ajustes > Terminal (si está instalada).
      const base =
        launch ??
        shellLaunch(useSettingsStore.getState().settings.shell, useCommandsStore.getState().paths);
      const spec = cwd && !base?.cwd ? { ...base, cwd } : (base ?? undefined);
      const session = await createSession(
        size?.cols ?? INITIAL_COLS,
        size?.rows ?? INITIAL_ROWS,
        spec,
      );
      // Antes de que llegue a la lista: así nunca aparece como pestaña.
      if (options?.chatOnly) useWorkspaceStore.getState().hideFromCanvas(session.id);
      set((s) => ({ sessions: [...s.sessions, session], error: null }));
      return session;
    } catch (error) {
      set({ error: message(error) });
      return null;
    }
  },

  rename: async (sessionId, title) => {
    try {
      const info = await renameSession(sessionId, title);
      set((s) => ({
        sessions: s.sessions.map((x) =>
          x.id === sessionId ? { ...x, title: info.title, renamed: true } : x,
        ),
        error: null,
      }));
    } catch (error) {
      set({ error: message(error) });
    }
  },

  close: async (sessionId) => {
    try {
      await closeSession(sessionId);
    } catch (error) {
      // Si el daemon ya no la tiene, igual se quita de la copia local.
      console.warn("close_session", error);
    }
    set({ sessions: get().sessions.filter((s) => s.id !== sessionId) });
  },

  resume: async (old, size) => {
    // Con conversación de Claude, la retoma; si no, vuelve a abrir el mismo programa (o la shell)
    // en la misma carpeta.
    const command = old.conversation ? ["claude", "--resume", old.conversation] : old.command;
    let session: SessionInfo;
    try {
      session = await createSession(size?.cols ?? INITIAL_COLS, size?.rows ?? INITIAL_ROWS, {
        command,
        cwd: old.cwd,
      });
    } catch (error) {
      set({ error: message(error) });
      return null;
    }
    // Sigue en el mismo proyecto aunque su carpeta no sea de ninguno.
    const owner = useWorkspaceStore.getState().assigned[old.id];
    if (owner !== undefined) useWorkspaceStore.getState().assign([session.id], owner);
    // La de un chat sigue fuera de las pestañas.
    if (useWorkspaceStore.getState().chatOnly[old.id]) {
      useWorkspaceStore.getState().hideFromCanvas(session.id);
    }
    set((s) => ({
      sessions: [...s.sessions.filter((x) => x.id !== old.id), session],
      replacedBy: { ...s.replacedBy, [old.id]: session.id },
      error: null,
    }));
    // El daemon olvida la vieja (y su conversación guardada): ya vive en la nueva.
    closeSession(old.id).catch((error: unknown) => console.warn("close_session", error));
    if (old.renamed) await get().rename(session.id, old.title);
    return get().sessions.find((x) => x.id === session.id) ?? session;
  },

  markExited: (sessionId, code) =>
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sessionId ? { ...x, exited: true, exitCode: code } : x,
      ),
    })),

  setProgramTitle: (sessionId, title) =>
    set((s) =>
      s.programTitles[sessionId] === title
        ? s
        : { programTitles: { ...s.programTitles, [sessionId]: title } },
    ),

  setAgentState: (sessionId, state, agent, conversation, plan, tool = null) =>
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sessionId
          ? {
              ...x,
              agentState: state,
              agent,
              conversation: conversation ?? x.conversation,
              plan: plan ?? x.plan,
              tool,
            }
          : x,
      ),
      doneUnseen: state === "done" ? s.doneUnseen : without(s.doneUnseen, sessionId),
    })),

  markDoneUnseen: (sessionId) =>
    set((s) =>
      s.doneUnseen[sessionId] ? s : { doneUnseen: { ...s.doneUnseen, [sessionId]: true } },
    ),

  markSeen: (sessionId) =>
    set((s) => (s.doneUnseen[sessionId] ? { doneUnseen: without(s.doneUnseen, sessionId) } : s)),
}));
