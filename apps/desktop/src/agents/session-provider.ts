import type { SessionInfo } from "@/lib/ipc";
import type { AgentProfile } from "./profiles";

/**
 * Qué agente corre en una sesión (`claude`, `codex`…), o `null` si es una shell. La misma regla
 * en la vista Terminal y en el lienzo, en este orden:
 * 1. el agente elegido al abrirla desde el menú (`providers`, del workspace);
 * 2. el que informan los hooks del agente (`session.agent`): sirve si se escribió a mano;
 * 3. el perfil de Ajustes cuyo nombre coincide con el título de la sesión.
 */
export function sessionProvider(
  session: Pick<SessionInfo, "id" | "agent" | "title">,
  providers: Record<string, string>,
  profiles: readonly Pick<AgentProfile, "name" | "provider">[],
): string | null {
  return (
    providers[session.id] ??
    session.agent ??
    profiles.find((p) => p.name.trim() === session.title.trim())?.provider ??
    null
  );
}
