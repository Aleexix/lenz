import { create } from "zustand";

/** Paneles que se abren a la izquierda del lienzo desde el dock. */
export type CanvasPanel = "files" | "git" | "agents" | "tasks" | "activity";

type CanvasPanelState = {
  /** El panel abierto, o `null` con el lienzo ocupando todo. */
  panel: CanvasPanel | null;
  /** Abre ese panel; si ya estaba abierto, lo cierra. */
  toggle: (panel: CanvasPanel) => void;
  close: () => void;
};

/** Qué panel lateral muestra el lienzo. Solo interfaz. */
export const useCanvasPanelStore = create<CanvasPanelState>((set) => ({
  panel: null,
  toggle: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  close: () => set({ panel: null }),
}));
