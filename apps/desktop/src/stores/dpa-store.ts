import { useEffect } from "react";
import { create } from "zustand";
import { type DpaError, type DpaTicket, dpaTickets, hasBackend } from "@/lib/ipc";
import { useSettingsStore } from "@/stores/settings-store";

/** Qué muestra el Tablero: las tareas del lienzo o los tickets de DPA. */
export type BoardSource = "tasks" | "dpa";

type DpaState = {
  tickets: DpaTicket[];
  /** Por qué falló el último pedido (`null` si salió bien o todavía no se pidió). */
  error: DpaError | null;
  loading: boolean;
  /** Cuándo llegaron los tickets que se ven, en ms (`null`: todavía nunca). */
  updatedAt: number | null;
  /** Fuente elegida en el Tablero (estado de UI). */
  source: BoardSource;
  setSource: (source: BoardSource) => void;
  /** Pide los tickets con este token. Si ya hay un pedido en curso, no lanza otro. */
  refresh: (token: string) => Promise<void>;
  /** Olvida los tickets (al cambiar o quitar el token). */
  reset: () => void;
};

/**
 * Copia de los tickets de la Integración DPA. La fuente de la verdad es BCM: aquí solo se guarda
 * la última respuesta para dibujar el Tablero.
 */
export const useDpaStore = create<DpaState>((set, get) => ({
  tickets: [],
  error: null,
  loading: false,
  updatedAt: null,
  source: "tasks",
  setSource: (source) => set({ source }),
  refresh: async (token) => {
    if (get().loading || !token || !hasBackend()) return;
    set({ loading: true });
    try {
      const result = await dpaTickets(token);
      // El token pudo cambiar mientras se esperaba: esa respuesta ya no sirve.
      if (useSettingsStore.getState().settings.dpaToken !== token) return;
      set(
        result.error
          ? { error: result.error }
          : { tickets: result.tickets, error: null, updatedAt: Date.now() },
      );
    } catch (e) {
      set({ error: { kind: "network", detail: String(e) } });
    } finally {
      set({ loading: false });
    }
  },
  reset: () => set({ tickets: [], error: null, updatedAt: null }),
}));

/**
 * Mantiene los tickets al día mientras se ve el Tablero de DPA: los pide al entrar y cada
 * `dpaRefresh` minutos (si es 0, solo a mano).
 */
export function useDpaPolling(active: boolean) {
  const token = useSettingsStore((s) => s.settings.dpaToken);
  const minutes = useSettingsStore((s) => s.settings.dpaRefresh);

  useEffect(() => {
    if (!active || !token) return;
    const { refresh, updatedAt } = useDpaStore.getState();
    const due = !updatedAt || (minutes > 0 && Date.now() - updatedAt > minutes * 60_000);
    if (due) void refresh(token);
    if (minutes <= 0) return;
    const timer = window.setInterval(() => void refresh(token), minutes * 60_000);
    return () => window.clearInterval(timer);
  }, [active, token, minutes]);
}
