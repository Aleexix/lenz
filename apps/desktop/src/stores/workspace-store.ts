import { create } from "zustand";
import { hasBackend, loadWorkspace, saveWorkspace } from "@/lib/ipc";

export type WorkspaceView = "chat" | "canvas" | "notes" | "board" | "settings";

type WorkspaceState = {
  /** Vista elegida en la barra superior. */
  view: WorkspaceView;
  /**
   * Agente de cada sesión (`claude`, `codex`…), para su ícono. Las que no están aquí se
   * reconocen por el nombre del perfil, o son una shell.
   */
  providers: Record<string, string>;
  /**
   * Proyecto de las sesiones que no están dentro de la carpeta de ningún proyecto (p. ej. un
   * agente con carpeta fija): el que se estaba viendo cuando aparecieron.
   */
  assigned: Record<string, string>;
  /**
   * Sesiones abiertas desde el Chat: no tienen nodo en el lienzo hasta que se piden ("Ver en el
   * lienzo"). Se guarda en el daemon (ver `CHAT_ONLY_KEY`).
   */
  chatOnly: Record<string, true>;
  /** Ya se leyó `chatOnly` del daemon (antes el lienzo no suma terminales nuevas). */
  chatOnlyLoaded: boolean;
  hideFromCanvas: (sessionId: string) => void;
  /** Una sesión del Chat pasa a tener su nodo en el lienzo. */
  showOnCanvas: (sessionId: string) => void;
  /** Olvida lo que se recordaba de las sesiones que ya no existen (con la lista completa). */
  forget: (aliveIds: string[]) => void;
  setView: (view: WorkspaceView) => void;
  setProvider: (sessionId: string, provider: string) => void;
  assign: (sessionIds: string[], key: string) => void;
};

/** Estado de UI de la pantalla de trabajo (no es estado del dominio). */
export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  view: "chat",
  providers: {},
  assigned: {},
  chatOnly: {},
  chatOnlyLoaded: !hasBackend(),

  hideFromCanvas: (sessionId) =>
    set((s) => (s.chatOnly[sessionId] ? s : { chatOnly: { ...s.chatOnly, [sessionId]: true } })),
  showOnCanvas: (sessionId) =>
    set((s) => {
      if (!s.chatOnly[sessionId]) return s;
      const { [sessionId]: _, ...chatOnly } = s.chatOnly;
      return { chatOnly };
    }),
  forget: (aliveIds) =>
    set((s) => {
      const alive = new Set(aliveIds);
      const keep = <T>(map: Record<string, T>) =>
        Object.fromEntries(Object.entries(map).filter(([id]) => alive.has(id)));
      const stale = [
        ...Object.keys(s.providers),
        ...Object.keys(s.assigned),
        ...Object.keys(s.chatOnly),
      ].some((id) => !alive.has(id));
      return stale
        ? {
            providers: keep(s.providers),
            assigned: keep(s.assigned),
            chatOnly: keep(s.chatOnly) as Record<string, true>,
          }
        : s;
    }),
  setView: (view) => set({ view }),
  setProvider: (sessionId, provider) =>
    set((s) => ({ providers: { ...s.providers, [sessionId]: provider } })),
  assign: (sessionIds, key) =>
    set((s) => {
      const fresh = sessionIds.filter((id) => s.assigned[id] !== key);
      if (fresh.length === 0) return s;
      const assigned = { ...s.assigned };
      for (const id of fresh) assigned[id] = key;
      return { assigned };
    }),
}));

// ---------------------------------------------------------------------------------------------
// Sesiones del Chat sin nodo: una lista de ids guardada en la tabla `workspace` del daemon
// ---------------------------------------------------------------------------------------------

/** Clave aparte de las de los proyectos (que son sus ids o `""`). */
const CHAT_ONLY_KEY = "lenz:chat-only";

if (hasBackend()) {
  loadWorkspace(CHAT_ONLY_KEY)
    .then((json) => {
      const ids: unknown = json ? JSON.parse(json) : [];
      const saved = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
      useWorkspaceStore.setState((s) => ({
        chatOnly: { ...Object.fromEntries(saved.map((id) => [id, true as const])), ...s.chatOnly },
        chatOnlyLoaded: true,
      }));
    })
    .catch((error: unknown) => {
      console.warn("load_workspace", error);
      useWorkspaceStore.setState({ chatOnlyLoaded: true });
    });

  useWorkspaceStore.subscribe((s, prev) => {
    if (s.chatOnly === prev.chatOnly || !s.chatOnlyLoaded) return;
    saveWorkspace(CHAT_ONLY_KEY, JSON.stringify(Object.keys(s.chatOnly))).catch((error: unknown) =>
      console.warn("save_workspace", error),
    );
  });
}
