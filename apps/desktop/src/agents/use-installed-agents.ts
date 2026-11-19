import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { AgentProfile } from "./profiles";

/** Perfiles de Proveedores cuyo comando está instalado, con el predeterminado primero. */
export function useInstalledAgents(open: boolean): AgentProfile[] {
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const defaultId = useSettingsStore((s) => s.settings.defaultProfile);
  const check = useCommandsStore((s) => s.check);
  const paths = useCommandsStore(useShallow((s) => profiles.map((x) => s.paths[x.command.trim()])));

  useEffect(() => {
    if (open) void check(profiles.map((x) => x.command));
  }, [open, profiles, check]);

  const installed = profiles.filter((_, i) => paths[i]);
  return [
    ...installed.filter((x) => x.id === defaultId),
    ...installed.filter((x) => x.id !== defaultId),
  ];
}
