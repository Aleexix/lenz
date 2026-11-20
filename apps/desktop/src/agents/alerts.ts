import { t } from "@/i18n/i18n";
import { hasBackend, systemNotification } from "@/lib/ipc";
import { isWindowActive } from "@/lib/use-window-active";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";

/**
 * Avisos de General: notificación del sistema y tono corto.
 * Hasta que el daemon reciba los hooks de los agentes, las señales son:
 * - la campana o la notificación (OSC 9 / OSC 777) que manda el programa de la terminal;
 * - el fin del proceso de una terminal;
 * - una tarea del lienzo con todas sus subtareas hechas (solo el tono).
 */

/** Una terminal que repite la campana no manda un aviso tras otro. */
const REPEAT_MS = 15_000;
const lastAlert = new Map<string, number>();

let permission: Promise<boolean> | null = null;

/**
 * Pide permiso para notificar (en Windows ya viene dado). Solo se recuerda un "sí":
 * si el sistema lo niega, se vuelve a consultar la próxima vez (el usuario pudo darlo después).
 */
export function ensureNotifyPermission(): Promise<boolean> {
  if (!hasBackend()) return Promise.resolve(false);
  if (permission) return permission;
  const asking = systemNotification.ensurePermission().catch(() => false);
  permission = asking;
  void asking.then((granted) => {
    if (!granted && permission === asking) permission = null;
  });
  return asking;
}

function notify(title: string, body: string) {
  if (!useSettingsStore.getState().settings.notify || isWindowActive()) return;
  void ensureNotifyPermission().then((granted) => {
    if (granted) systemNotification.send(title, body);
  });
}

let audio: AudioContext | null = null;

/** Dos notas cortas y suaves, generadas en el momento (sin archivos de audio). */
export function playChime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    void ctx.resume();
    const start = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const at = start + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.12, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.36);
    });
  } catch (error) {
    console.warn("chime", error);
  }
}

function chime() {
  if (useSettingsStore.getState().settings.sound) playChime();
}

const sessionTitle = (sessionId: string) =>
  useSessionsStore.getState().sessions.find((s) => s.id === sessionId)?.title ||
  t().canvas.kinds.terminal;

/** El programa de la terminal pidió atención (campana u OSC de notificación). */
export function alertAttention(sessionId: string) {
  const now = Date.now();
  if (now - (lastAlert.get(sessionId) ?? 0) < REPEAT_MS) return;
  lastAlert.set(sessionId, now);
  const m = t().alerts;
  notify(m.attention(sessionTitle(sessionId)), m.attentionBody);
  chime();
}

/** Una tarea del lienzo quedó con todas sus subtareas hechas. */
export function alertTaskDone() {
  chime();
}

/** Un temporizador del lienzo llegó a cero: notificación (si Lenz no está al frente) y tono. */
export function alertTimerDone(label: string) {
  const m = t().alerts;
  notify(m.timerDone(label), m.timerDoneBody);
  chime();
}

/** Avisa cuando el proceso de una terminal termina. Devuelve la función que lo apaga. */
export function watchSessionExits(): () => void {
  return useSessionsStore.subscribe((state, prev) => {
    const before = new Map(prev.sessions.map((s) => [s.id, s.exited]));
    for (const session of state.sessions) {
      // Solo las que estaban vivas: al cargar la lista o reconectar no se avisa de golpe.
      if (!session.exited || before.get(session.id) !== false) continue;
      lastAlert.delete(session.id);
      const m = t().alerts;
      notify(
        m.finished(session.title || t().canvas.kinds.terminal),
        m.finishedBody(session.exitCode),
      );
      chime();
    }
  });
}
