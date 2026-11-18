import { create } from "zustand";
import { leaves, type PaneNode, removePane } from "@/terminal/pane-layout";

export type WorkspaceView = "terminal" | "canvas" | "settings";

type WorkspaceState = {
  /** Vista elegida en la barra lateral. */
  view: WorkspaceView;
  /** Orden de las pestañas de la vista Terminal: una por sesión viva del daemon. */
  tabs: string[];
  /** Pestaña activa. En la vista dividida, el panel con el foco. */
  activeSessionId: string | null;
  /** Vista dividida (2 a 4 paneles), o `null` para ver una sola terminal. */
  layout: PaneNode | null;
  setView: (view: WorkspaceView) => void;
  setActiveSession: (sessionId: string | null) => void;
  setLayout: (layout: PaneNode | null) => void;
  /**
   * Ajusta las pestañas a las sesiones vivas: quita las que ya no existen (también de la vista
   * dividida) y suma al final las nuevas, sin cambiar el orden que eligió el usuario.
   */
  syncTabs: (aliveIds: string[]) => void;
  /** Mueve una pestaña a la posición `index` (antes de la pestaña que hoy está ahí). */
  moveTab: (sessionId: string, index: number) => void;
};

/** Estado de UI de la pantalla de trabajo (no es estado del dominio). */
export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  view: "terminal",
  tabs: [],
  activeSessionId: null,
  layout: null,

  setView: (view) => set({ view }),

  setActiveSession: (activeSessionId) => set({ activeSessionId }),

  // Un árbol de un solo panel no es una vista dividida.
  setLayout: (layout) => set({ layout: layout?.kind === "split" ? layout : null }),

  syncTabs: (aliveIds) =>
    set((s) => {
      const alive = new Set(aliveIds);
      const kept = s.tabs.filter((id) => alive.has(id));
      const known = new Set(kept);
      const tabs = [...kept, ...aliveIds.filter((id) => !known.has(id))];

      let layout = s.layout;
      for (const id of layout ? leaves(layout) : []) {
        if (!alive.has(id) && layout) layout = removePane(layout, id);
      }
      if (layout?.kind !== "split") layout = null;

      let active = s.activeSessionId;
      if (!active || !alive.has(active)) {
        // La vecina de la que se cerró, o la última.
        const gone = active ? s.tabs.indexOf(active) : -1;
        active =
          (gone === -1 ? tabs[tabs.length - 1] : tabs[Math.min(gone, tabs.length - 1)]) ?? null;
      }

      const same =
        tabs.length === s.tabs.length &&
        tabs.every((id, i) => id === s.tabs[i]) &&
        layout === s.layout &&
        active === s.activeSessionId;
      return same ? s : { tabs, layout, activeSessionId: active };
    }),

  moveTab: (sessionId, index) =>
    set((s) => {
      const from = s.tabs.indexOf(sessionId);
      if (from === -1) return s;
      const tabs = s.tabs.filter((id) => id !== sessionId);
      // Al sacarla, las de después se corren un lugar.
      const to = Math.max(0, Math.min(from < index ? index - 1 : index, tabs.length));
      tabs.splice(to, 0, sessionId);
      return tabs.every((id, i) => id === s.tabs[i]) ? s : { tabs };
    }),
}));
