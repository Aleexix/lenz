import { sessionProvider } from "@/agents/session-provider";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { programTitle } from "@/terminal/tab-identity";
import { PROVIDERS } from "./ProviderLogo";

/**
 * Cómo se presenta una terminal del lienzo: el agente que corre (para su logo) y el nombre a
 * mostrar. En orden: el que le puso el usuario en Lenz; el que puso el programa en el título de
 * la terminal (p. ej. `claude --name api`), como en las pestañas de la vista Terminal; el del
 * agente ("Claude Code"); y si no, el de la shell.
 */
export function useTerminalIdentity(sessionId: string, title: string) {
  const session = useSessionsStore((s) => s.sessions.find((x) => x.id === sessionId));
  const fromProgram = useSessionsStore((s) => programTitle(s.programTitles[sessionId]));
  const providers = useWorkspaceStore((s) => s.providers);
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const provider = session ? sessionProvider(session, providers, profiles) : null;
  const name = provider ? PROVIDERS[provider]?.name : undefined;
  if (session?.renamed) return { provider, title };
  return { provider, title: fromProgram ?? name ?? title };
}
