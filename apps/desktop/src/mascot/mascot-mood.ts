/**
 * Qué cara pone la mascota según lo que pasa en las terminales. Función pura: la mascota la
 * recalcula cada vez que cambia algo (o cada pocos segundos, por el reloj).
 *
 * Por ahora las señales son las que ya tiene Lenz: una terminal que pide atención (campana u
 * OSC 9 / 777) y el fin de un proceso. Cuando el daemon reporte el estado de los agentes por
 * hooks, llegarán también los que están trabajando (`state: "working"`).
 */

export type Mood = "idle" | "working" | "waiting" | "celebrate" | "sleep";

export type MascotAgent = {
  sessionId: string;
  /** Nombre visible de la pestaña. */
  name: string;
  state: "working" | "waiting";
  /** Segundos Unix desde que está en ese estado. */
  since: number;
};

/** Algo que acaba de pasar y merece una reacción (la mascota la muestra unos segundos). */
export type Reaction = {
  /** `done`: el proceso terminó bien; `failed`: terminó con un código de error. */
  kind: "done" | "failed";
  sessionId: string;
  name: string;
  /** Código de salida del proceso. */
  code: number | null;
  /** Milisegundos (reloj del navegador) en que pasó. */
  at: number;
};

export type MascotView = {
  mood: Mood;
  /** Texto del globo. */
  message: string;
  /** Sesión a la que lleva un clic, si corresponde. */
  target: string | null;
  /** Cuántos agentes están trabajando (para la insignia). */
  working: number;
};

/** Textos de la mascota en el idioma elegido (`i18n`, sección `mascot`). */
export type MascotTexts = {
  needsYou: (name: string, others: number) => string;
  finished: (name: string) => string;
  failed: (name: string, code: number | null) => string;
  working: (name: string, duration: string) => string;
  workingMany: (count: number) => string;
  sleep: string;
  /** Consejos que se turnan mientras no pasa nada. */
  tips: readonly string[];
};

/** Cuánto dura la reacción a un proceso que terminó. */
export const CELEBRATE_MS = 7000;
/** Sin actividad por este tiempo, la mascota se duerme. */
export const SLEEP_AFTER_MS = 5 * 60 * 1000;
/** Cada cuánto cambia el consejo. */
const TIP_MS = 120_000;

/** `45 s`, `3 min`, `1 h 5 min`. */
export function shortDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

export function mascotMood(
  agents: MascotAgent[],
  reaction: Reaction | null,
  now: number,
  lastActivity: number,
  texts: MascotTexts,
): MascotView {
  const working = agents.filter((a) => a.state === "working");
  const waiting = agents.filter((a) => a.state === "waiting");

  // 1. Alguien te necesita: es lo más importante.
  const first = waiting[0];
  if (first) {
    return {
      mood: "waiting",
      message: texts.needsYou(first.name, waiting.length - 1),
      target: first.sessionId,
      working: working.length,
    };
  }

  // 2. Un proceso terminó hace poco: celebra, o avisa si terminó con error.
  if (reaction && now - reaction.at < CELEBRATE_MS) {
    const ok = reaction.kind === "done";
    return {
      mood: ok ? "celebrate" : "waiting",
      message: ok ? texts.finished(reaction.name) : texts.failed(reaction.name, reaction.code),
      target: reaction.sessionId,
      working: working.length,
    };
  }

  // 3. Hay trabajo en curso.
  const busy = working[0];
  if (busy) {
    const elapsed = Math.max(0, now / 1000 - busy.since);
    return {
      mood: "working",
      message:
        working.length === 1
          ? texts.working(busy.name, shortDuration(elapsed))
          : texts.workingMany(working.length),
      target: null,
      working: working.length,
    };
  }

  // 4. Nada que hacer: un consejo, o a dormir si no hay nadie.
  if (now - lastActivity > SLEEP_AFTER_MS) {
    return { mood: "sleep", message: texts.sleep, target: null, working: 0 };
  }
  const tip = texts.tips[Math.floor(now / TIP_MS) % Math.max(1, texts.tips.length)] ?? "";
  return { mood: "idle", message: tip, target: null, working: 0 };
}
