import { create } from "zustand";
import type { Reaction } from "@/mascot/mascot-mood";

type MascotState = {
  /** Lo último que pasó y merece reacción (un proceso que terminó). */
  reaction: Reaction | null;
  /** Última vez (ms) que hubo actividad: teclas, mouse o algo que pasó en las terminales. */
  lastActivity: number;
  /** Sesiones que pidieron atención y todavía no miraste, con desde cuándo (segundos Unix). */
  attention: Record<string, number>;
  react: (reaction: Omit<Reaction, "at">) => void;
  /** Hubo actividad: la mascota no se duerme (o se despierta). */
  poke: () => void;
  /** La terminal pidió atención (campana u OSC de notificación). */
  needsYou: (sessionId: string) => void;
  /** Ya la miraste. */
  seen: (sessionId: string) => void;
  /** Olvida las sesiones que ya no existen. */
  prune: (aliveIds: string[]) => void;
};

/** Estado de la mascota: reacciones, actividad y quién te espera. Solo interfaz. */
export const useMascotStore = create<MascotState>((set) => ({
  reaction: null,
  lastActivity: Date.now(),
  attention: {},

  react: (reaction) => {
    const now = Date.now();
    set({ reaction: { ...reaction, at: now }, lastActivity: now });
  },

  poke: () => set({ lastActivity: Date.now() }),

  needsYou: (sessionId) =>
    set((s) =>
      sessionId in s.attention
        ? { lastActivity: Date.now() }
        : {
            attention: { ...s.attention, [sessionId]: Math.floor(Date.now() / 1000) },
            lastActivity: Date.now(),
          },
    ),

  seen: (sessionId) =>
    set((s) => {
      if (!(sessionId in s.attention)) return s;
      const { [sessionId]: _, ...rest } = s.attention;
      return { attention: rest };
    }),

  prune: (aliveIds) =>
    set((s) => {
      const alive = new Set(aliveIds);
      const ids = Object.keys(s.attention);
      if (ids.every((id) => alive.has(id))) return s;
      return {
        attention: Object.fromEntries(
          ids.filter((id) => alive.has(id)).map((id) => [id, s.attention[id] ?? 0]),
        ),
      };
    }),
}));
