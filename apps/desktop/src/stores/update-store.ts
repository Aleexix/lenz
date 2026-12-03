import { create } from "zustand";
import { notify } from "@/agents/alerts";
import { type NotesGroup, parseNotes } from "@/app/release-notes";
import { t } from "@/i18n/i18n";
import { type AppUpdate, checkAppUpdate, hasBackend, relaunchApp } from "@/lib/ipc";
import { useSettingsStore } from "./settings-store";

type UpdateStatus = "idle" | "checking" | "current" | "available" | "installing" | "error";

type UpdateState = {
  status: UpdateStatus;
  /** Versión disponible, si hay una. */
  version: string | null;
  /** Novedades de la versión disponible (del release); `null` si no trae. */
  notes: NotesGroup[] | null;
  /** Avance de la descarga (0 a 1), o `null` si no se sabe. */
  progress: number | null;
  /** El aviso se cerró con "Más tarde" (vuelve al abrir Lenz otra vez). */
  dismissed: boolean;
  /** Lenz se acaba de actualizar a esta versión (se avisa una vez al abrir). */
  updatedTo: string | null;
  check: () => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
  /** Al abrir: compara la versión con la de la última vez. */
  noteVersion: (version: string) => void;
  clearUpdated: () => void;
};

/** El objeto del plugin no va en el estado: no es un dato, es la descarga pendiente. */
let pending: AppUpdate | null = null;

/** Estado del actualizador de Lenz (no del daemon: ese es `DaemonUpdateNotice`). */
export const useUpdateStore = create<UpdateState>()((set, get) => ({
  status: "idle",
  version: null,
  notes: null,
  progress: null,
  dismissed: false,
  updatedTo: null,

  check: async () => {
    if (!hasBackend() || get().status === "checking" || get().status === "installing") return;
    set({ status: "checking" });
    try {
      pending = await checkAppUpdate();
      set(
        pending
          ? { status: "available", version: pending.version, notes: releaseNotes(pending.notes) }
          : { status: "current", version: null, notes: null },
      );
      if (pending) notifyOnce(pending.version);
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

  noteVersion: (version) => {
    const settings = useSettingsStore.getState();
    const last = settings.settings.lastVersion;
    if (last === version) return;
    // La primera vez que se abre (recién instalado) no hay nada que avisar.
    if (last) set({ updatedTo: version });
    settings.update({ lastVersion: version });
  },

  clearUpdated: () => set({ updatedTo: null }),
}));

/** Las novedades del texto del release, o `null` si no trae viñetas. */
function releaseNotes(text: string | null): NotesGroup[] | null {
  const groups = text ? parseNotes(text) : [];
  return groups.length > 0 ? groups : null;
}

/** Notificación del sistema una sola vez por versión, y solo si Lenz no está al frente. */
function notifyOnce(version: string) {
  const settings = useSettingsStore.getState();
  if (settings.settings.notifiedUpdate === version) return;
  const text = t().app.appUpdate;
  if (notify(text.notifyTitle(version), text.notifyBody)) {
    settings.update({ notifiedUpdate: version });
  }
}
