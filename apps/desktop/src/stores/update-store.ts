import { create } from "zustand";
import { type AppUpdate, checkAppUpdate, hasBackend, relaunchApp } from "@/lib/ipc";

type UpdateStatus = "idle" | "checking" | "current" | "available" | "installing" | "error";

type UpdateState = {
  status: UpdateStatus;
  /** Versión disponible, si hay una. */
  version: string | null;
  /** Avance de la descarga (0 a 1), o `null` si no se sabe. */
  progress: number | null;
  /** El aviso de arriba se cerró con "Más tarde" (vuelve al abrir Lenz otra vez). */
  dismissed: boolean;
  check: () => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
};

/** El objeto del plugin no va en el estado: no es un dato, es la descarga pendiente. */
let pending: AppUpdate | null = null;

/** Estado del actualizador de Lenz (no del daemon: ese es `DaemonUpdateNotice`). */
export const useUpdateStore = create<UpdateState>()((set, get) => ({
  status: "idle",
  version: null,
  progress: null,
  dismissed: false,

  check: async () => {
    if (!hasBackend() || get().status === "checking" || get().status === "installing") return;
    set({ status: "checking" });
    try {
      pending = await checkAppUpdate();
      set(
        pending
          ? { status: "available", version: pending.version }
          : { status: "current", version: null },
      );
    } catch (error) {
      console.warn("check_update", error);
      set({ status: "error" });
    }
  },

  install: async () => {
    if (!pending || get().status === "installing") return;
    set({ status: "installing", progress: null });
    try {
      await pending.install((progress) => set({ progress }));
      await relaunchApp();
    } catch (error) {
      console.warn("install_update", error);
      set({ status: "error" });
    }
  },

  dismiss: () => set({ dismissed: true }),
}));
