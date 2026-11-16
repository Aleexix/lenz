import { create } from "zustand";

export type WorkspaceView = "terminal" | "canvas" | "settings";

type WorkspaceState = {
  /** Vista elegida en la barra lateral. */
  view: WorkspaceView;
  /** Sesiones abiertas como pestañas en la vista Terminal, en orden. */
  tabs: string[];
  /** Sesión visible en la vista Terminal. */
  activeSessionId: string | null;
  setView: (view: WorkspaceView) => void;
  /** Abre la sesión en una pestaña (o la enfoca si ya estaba abierta). */
  openSession: (sessionId: string) => void;
  /** Cierra la pestaña; la sesión sigue viva en el daemon. */
  closeTab: (sessionId: string) => void;
  /** Quita las pestañas de sesiones que ya no existen. */
  pruneTabs: (aliveIds: string[]) => void;
};

/** Estado de UI de la pantalla de trabajo (no es estado del dominio). */
export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  view: "terminal",
  tabs: [],
  activeSessionId: null,

  setView: (view) => set({ view }),

  openSession: (sessionId) =>
    set((s) => ({
      tabs: s.tabs.includes(sessionId) ? s.tabs : [...s.tabs, sessionId],
      activeSessionId: sessionId,
    })),

  closeTab: (sessionId) =>
    set((s) => {
      const index = s.tabs.indexOf(sessionId);
      const tabs = s.tabs.filter((id) => id !== sessionId);
      if (s.activeSessionId !== sessionId) return { tabs };
      // Al cerrar la pestaña activa se pasa a la vecina.
      const next = tabs[Math.min(index, tabs.length - 1)] ?? null;
      return { tabs, activeSessionId: next };
    }),

  pruneTabs: (aliveIds) =>
    set((s) => {
      const alive = new Set(aliveIds);
      const tabs = s.tabs.filter((id) => alive.has(id));
      if (tabs.length === s.tabs.length) return s;
      const active =
        s.activeSessionId && alive.has(s.activeSessionId) ? s.activeSessionId : (tabs[0] ?? null);
      return { tabs, activeSessionId: active };
    }),
}));
