import { create } from "zustand";

/** Qué pasó: un agente te necesita o terminó, un proceso se cerró, una tarea o un temporizador. */
export type ActivityKind =
  | "needsInput"
  | "agentDone"
  | "exited"
  | "failed"
  | "taskDone"
  | "timerDone"
  | "commit"
  | "push";

export type ActivityEntry = {
  id: number;
  /** Cuándo pasó (ms desde epoch). */
  at: number;
  kind: ActivityKind;
  /** De quién: el nombre de la terminal, la tarea, el temporizador o el repositorio. */
  label: string;
  /** Nodo del lienzo al que lleva el clic (una terminal usa el id de su sesión). */
  nodeId: string | null;
};

/** Lo que se guarda; lo más viejo se descarta. */
export const ACTIVITY_LIMIT = 100;

type ActivityState = {
  /** Lo más nuevo primero. */
  entries: ActivityEntry[];
  /** Hasta cuándo se vio la actividad (al abrir el panel): lo posterior cuenta como nuevo. */
  seenAt: number;
  log: (kind: ActivityKind, label: string, nodeId?: string | null) => void;
  markSeen: () => void;
  clear: () => void;
};

let seq = 0;

/**
 * Actividad reciente de esta sesión de la app (panel "Actividad" del lienzo). Es un registro de
 * interfaz: vive en memoria y se pierde al cerrar Lenz.
 */
export const useActivityStore = create<ActivityState>((set) => ({
  entries: [],
  seenAt: 0,
  log: (kind, label, nodeId = null) =>
    set((s) => ({
      entries: [{ id: ++seq, at: Date.now(), kind, label, nodeId }, ...s.entries].slice(
        0,
        ACTIVITY_LIMIT,
      ),
    })),
  markSeen: () => set({ seenAt: Date.now() }),
  clear: () => set({ entries: [], seenAt: Date.now() }),
}));

/** Cuántas entradas llegaron después de la última vez que se miró el panel. */
export const unseenCount = (s: Pick<ActivityState, "entries" | "seenAt">) =>
  s.entries.filter((e) => e.at > s.seenAt).length;
