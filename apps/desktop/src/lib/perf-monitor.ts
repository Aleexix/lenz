/**
 * Medidor de rendimiento de la UI: cuadros por segundo, el peor cuadro, tareas largas del hilo
 * principal y memoria de JS. Solo mide mientras alguien está suscrito (el panel abierto): cerrado
 * no cuesta nada.
 *
 * Las tareas largas (`longtask`) y la memoria (`performance.memory`) solo existen en Chromium
 * (WebView2 en Windows). En macOS (WebKit) salen como `null`.
 */

export type PerfSample = {
  /** Cuadros dibujados en el último segundo. */
  fps: number;
  /** El cuadro más lento del último segundo, en ms (16,7 ms = 60 fps). */
  worstFrame: number;
  /** Tareas de más de 50 ms en los últimos 10 s; `null` si el navegador no las informa. */
  longTasks: number | null;
  /** La más larga de esas tareas, en ms. */
  longestTask: number | null;
  /** Memoria de JS en uso, en MB; `null` si el navegador no la informa. */
  heapMb: number | null;
};

type Listener = (sample: PerfSample) => void;

const LONG_TASK_WINDOW = 10_000;
const listeners = new Set<Listener>();
let stop: (() => void) | null = null;

type MemoryInfo = { usedJSHeapSize: number };
const memory = () => (performance as Performance & { memory?: MemoryInfo }).memory;

function start(): () => void {
  let frames = 0;
  let worst = 0;
  let last = performance.now();
  let windowStart = last;
  let raf = 0;
  const tasks: { at: number; ms: number }[] = [];

  let observer: PerformanceObserver | null = null;
  const longTaskSupported = PerformanceObserver.supportedEntryTypes?.includes("longtask") ?? false;
  if (longTaskSupported) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        tasks.push({ at: entry.startTime, ms: entry.duration });
    });
    observer.observe({ type: "longtask", buffered: false });
  }

  const tick = (now: number) => {
    frames++;
    worst = Math.max(worst, now - last);
    last = now;
    if (now - windowStart >= 1000) {
      while (tasks.length > 0 && (tasks[0]?.at ?? now) < now - LONG_TASK_WINDOW) tasks.shift();
      const mem = memory();
      const sample: PerfSample = {
        fps: Math.round((frames * 1000) / (now - windowStart)),
        worstFrame: Math.round(worst),
        longTasks: longTaskSupported ? tasks.length : null,
        longestTask: longTaskSupported
          ? Math.round(tasks.reduce((max, t) => Math.max(max, t.ms), 0))
          : null,
        heapMb: mem ? Math.round(mem.usedJSHeapSize / 1_048_576) : null,
      };
      for (const listener of listeners) listener(sample);
      frames = 0;
      worst = 0;
      windowStart = now;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    observer?.disconnect();
  };
}

/** Recibe una muestra por segundo. Devuelve la función que cancela la suscripción. */
export function subscribePerf(listener: Listener): () => void {
  listeners.add(listener);
  if (!stop) stop = start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
    }
  };
}
