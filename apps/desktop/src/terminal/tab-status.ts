import type { SessionInfo } from "@/lib/ipc";

/**
 * Lo que muestra la pestaña junto al nombre: amarillo cargando = trabajando, azul = te necesita,
 * verde = terminó, rojo = falló. `null`: nada (una shell abierta o un agente sin informar).
 */
export type TabStatus = "working" | "needsInput" | "done" | "failed";

export function tabStatus(
  session: Pick<SessionInfo, "exited" | "exitCode" | "agentState" | "dormant">,
): TabStatus | null {
  // De antes de reiniciar el daemon: no terminó bien ni mal, quedó en pausa.
  if (session.dormant) return null;
  if (session.exited) return session.exitCode === 0 ? "done" : "failed";
  return session.agentState ?? null;
}
