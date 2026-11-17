import { create } from "zustand";
import { findCommands, hasBackend } from "@/lib/ipc";

type CommandsState = {
  /** Ruta de cada comando en el PATH del daemon; `null` si no está. Sin clave = no se buscó. */
  paths: Record<string, string | null>;
  /** Busca los comandos que falten (o todos, con `force`). */
  check: (names: string[], force?: boolean) => Promise<void>;
};

/** Qué CLIs de agentes están instalados. Lo responde el daemon, que es quien los lanza. */
export const useCommandsStore = create<CommandsState>((set, get) => ({
  paths: {},

  check: async (names, force = false) => {
    if (!hasBackend()) return;
    const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))].filter(
      (n) => force || !(n in get().paths),
    );
    if (wanted.length === 0) return;
    try {
      const found = await findCommands(wanted);
      set((s) => ({
        paths: { ...s.paths, ...Object.fromEntries(wanted.map((n, i) => [n, found[i] ?? null])) },
      }));
    } catch (error) {
      console.warn("find_commands", error);
    }
  },
}));
