import { t } from "@/i18n/i18n";
import { type AgentState, hasBackend, systemNotification } from "@/lib/ipc";
import { isWindowActive } from "@/lib/use-window-active";
import { projectOfSession } from "@/projects/project-sessions";
import { useActivityStore } from "@/stores/activity-store";
import { useCanvasStore } from "@/stores/canvas-store";
import { useChatStore } from "@/stores/chat-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { sessionTitle as tabTitle } from "@/terminal/tab-identity";

/**
 * Avisos de General: notificación del sistema y tono corto.
 * Las señales son:
 * - los hooks del agente (Claude Code): te necesita o terminó su turno;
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

/**
 * Notificación del sistema si está activa en General y la ventana no está al frente.
 * Devuelve `false` si no se intentó mandar (para que quien llama no la dé por avisada).
 */
export function notify(title: string, body: string): boolean {
  if (!useSettingsStore.getState().settings.notify || isWindowActive()) return false;
  void ensureNotifyPermission().then((granted) => {
    if (granted) systemNotification.send(title, body);
  });
  return true;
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

/**
 * ¿El usuario está mirando esa terminal? Lenz al frente y, en el lienzo, con ella ampliada; o
 * en el Chat, con su conversación abierta.
 */
export function isLookingAt(sessionId: string): boolean {
  if (!isWindowActive()) return false;
  const workspace = useWorkspaceStore.getState();
  if (workspace.view === "canvas") return useCanvasStore.getState().focusId === sessionId;
  if (workspace.view !== "chat") return false;
  const { selected } = useChatStore.getState();
  const session = useSessionsStore.getState().sessions.find((s) => s.id === sessionId);
  return !!selected && session?.conversation === selected;
}

/** Nombre de la conversación del Chat de una sesión (el que le puso el usuario, o el de Claude). */
function chatTitle(conversation: string | null | undefined): string | null {
  if (!conversation) return null;
  const custom = useSettingsStore.getState().settings.chatTitles[conversation];
  return (
    custom ??
    useChatStore.getState().conversations.find((c) => c.id === conversation)?.title ??
    null
  );
}

/**
 * El último aviso de una sesión del Chat (sin pestaña): al volver a Lenz poco después, se abre
 * esa conversación en el Chat.
 */
const JUMP_MS = 5 * 60_000;
let chatJump: { conversation: string; at: number } | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("focus", () => {
    const jump = chatJump;
    chatJump = null;
    if (!jump || Date.now() - jump.at > JUMP_MS) return;
    useWorkspaceStore.getState().setView("chat");
    void useChatStore.getState().select(jump.conversation);
  });
}

/**
 * Cambió el estado del agente de una sesión (por sus hooks). Si ahora te necesita o terminó su
 * turno y no estás mirando su pestaña: notificación del sistema, tono y punto en el rail.
 */
export function alertAgentState(sessionId: string, state: AgentState | null) {
  if (state !== "needsInput" && state !== "done") return;
  // La actividad lo registra siempre, aunque estés mirando esa terminal.
  const current = useSessionsStore.getState();
  const info = current.sessions.find((s) => s.id === sessionId);
  if (info) {
    const label = tabTitle(info, current.programTitles[sessionId]) || t().canvas.kinds.terminal;
    useActivityStore
      .getState()
      .log(state === "needsInput" ? "needsInput" : "agentDone", label, sessionId);
  }
  if (isLookingAt(sessionId)) return;
  if (state === "done") useSessionsStore.getState().markDoneUnseen(sessionId);
  // El mismo pedido suele traer también la campana: un solo aviso.
  lastAlert.set(sessionId, Date.now());
  const { sessions, programTitles } = useSessionsStore.getState();
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return;
  const name = tabTitle(session, programTitles[sessionId]) || t().canvas.kinds.terminal;
  const { projects } = useSettingsStore.getState().settings;
  const projectId = projectOfSession(session, projects, useWorkspaceStore.getState().assigned);
  const project = projects.find((p) => p.id === projectId)?.name ?? null;
  const m = t().alerts;
  // Las del Chat (sin pestaña) se nombran por su conversación y llevan ahí al volver.
  const inChat = !!useWorkspaceStore.getState().chatOnly[sessionId] && !!session.conversation;
  const title = inChat ? (chatTitle(session.conversation) ?? name) : name;
  const sent = notify(
    state === "needsInput" ? m.attention(title) : m.agentDone(title),
    inChat
      ? t().chat.notifyBody
      : state === "needsInput"
        ? m.agentNeedsBody(project)
        : m.agentDoneBody(project),
  );
  if (inChat && sent && session.conversation) {
    chatJump = { conversation: session.conversation, at: Date.now() };
  }
  chime();
}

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
export function alertTaskDone(title: string, nodeId: string) {
  useActivityStore.getState().log("taskDone", title, nodeId);
  chime();
}

/** Un temporizador del lienzo llegó a cero: notificación (si Lenz no está al frente) y tono. */
export function alertTimerDone(label: string, nodeId: string) {
  const m = t().alerts;
  useActivityStore.getState().log("timerDone", label, nodeId);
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
      useActivityStore
        .getState()
        .log(
          session.exitCode === null || session.exitCode === 0 ? "exited" : "failed",
          session.title || t().canvas.kinds.terminal,
          session.id,
        );
      notify(
        m.finished(session.title || t().canvas.kinds.terminal),
        m.finishedBody(session.exitCode),
      );
      chime();
    }
  });
}
