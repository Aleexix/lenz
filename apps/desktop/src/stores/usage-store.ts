import { useEffect } from "react";
import { create } from "zustand";
import {
  type ConversationUsage,
  type ProviderUsage,
  startOfToday,
  summarizeByProvider,
  usageByConversation,
  WINDOW_MS,
} from "@/canvas/usage-summary";
import { agentUsage, type ClaudeLimits, claudeLimits, hasBackend } from "@/lib/ipc";

/**
 * Consumo de los agentes (tokens) y límites del plan de Claude: una sola consulta al daemon
 * para todas las píldoras de uso (lienzo y explorador). Copia de lo que lee el daemon.
 */

/** Cada cuánto se vuelve a preguntar mientras Lenz está a la vista. El daemon lee los registros
 * de forma incremental, así que es barato. */
const REFRESH_MS = 10 * 1000;

type UsageState = {
  usage: ProviderUsage[];
  /** Uso de hoy por conversación de Claude Code (para el gasto de cada terminal). */
  byConversation: Record<string, ConversationUsage>;
  limits: ClaudeLimits | null;
  /** Cuándo se leyó (para "hace 2 min"). */
  now: number;
  refresh: () => void;
  setLimits: (limits: ClaudeLimits) => void;
};

export const useUsageStore = create<UsageState>((set) => ({
  usage: [],
  byConversation: {},
  limits: null,
  now: Date.now(),
  refresh: () => {
    if (!hasBackend()) return;
    const at = Date.now();
    claudeLimits()
      .then((limits) => set({ limits }))
      .catch(() => set({ limits: null }));
    // Desde ayer a medianoche: el panel de métricas compara con ayer.
    agentUsage(Math.min(startOfToday(at) - 24 * 60 * 60 * 1000, at - WINDOW_MS))
      .then((buckets) =>
        set({
          usage: summarizeByProvider(buckets, at),
          byConversation: usageByConversation(buckets, at),
          now: at,
        }),
      )
      .catch(() => set({ usage: [], byConversation: {} }));
  },
  setLimits: (limits) => set({ limits }),
}));

/** Cuántas píldoras de uso hay montadas: el sondeo corre mientras haya al menos una. */
let watchers = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const refreshIfVisible = () => {
  if (!document.hidden) useUsageStore.getState().refresh();
};

function start() {
  useUsageStore.getState().refresh();
  timer = setInterval(refreshIfVisible, REFRESH_MS);
  window.addEventListener("focus", refreshIfVisible);
  document.addEventListener("visibilitychange", refreshIfVisible);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  window.removeEventListener("focus", refreshIfVisible);
  document.removeEventListener("visibilitychange", refreshIfVisible);
}

/** Mantiene el consumo al día mientras el componente esté montado. */
export function useUsagePolling() {
  useEffect(() => {
    if (!hasBackend()) return;
    watchers += 1;
    if (watchers === 1) start();
    return () => {
      watchers -= 1;
      if (watchers === 0) stop();
    };
  }, []);
}
