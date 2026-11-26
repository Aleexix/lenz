import { sessionProvider } from "@/agents/session-provider";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { PROVIDERS } from "./ProviderLogo";

/**
 * Cómo se presenta una terminal del lienzo: el agente que corre (para su logo) y el nombre a
 * mostrar. Con un agente conocido se muestra su nombre ("Claude Code") en vez del de la shell,
 * salvo que el usuario le haya puesto uno.
 */
export function useTerminalIdentity(sessionId: string, title: string) {
  const session = useSessionsStore((s) => s.sessions.find((x) => x.id === sessionId));
  const providers = useWorkspaceStore((s) => s.providers);
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const provider = session ? sessionProvider(session, providers, profiles) : null;
  const name = provider ? PROVIDERS[provider]?.name : undefined;
  return { provider, title: name && !session?.renamed ? name : title };
}
