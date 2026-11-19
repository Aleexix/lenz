import { create } from "zustand";
import { hasBackend, loadSettings, saveSettings } from "@/lib/ipc";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
} from "@/settings/persistence";

type SettingsState = {
  /** Copia de los ajustes guardados en el daemon. */
  settings: AppSettings;
  /** Lo que el usuario cambió antes de que llegaran los ajustes del daemon: no se pisa. */
  changed: Partial<AppSettings>;
  /** Ya se intentó traer los ajustes del daemon (con o sin éxito). */
  loaded: boolean;
  /** Trae los ajustes guardados en el daemon. */
  restore: () => Promise<void>;
  /** Cambia uno o más ajustes y los guarda en el daemon. */
  update: (patch: Partial<Omit<AppSettings, "v">>) => void;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  changed: {},
  loaded: false,

  restore: async () => {
    if (!hasBackend()) return;
    try {
      const document = await loadSettings();
      if (document) set({ settings: { ...parseSettings(document), ...get().changed } });
    } catch (error) {
      console.warn("load_settings", error);
    } finally {
      set({ loaded: true });
    }
  },

  update: (patch) => {
    const { settings: current, changed } = get();
    if (Object.entries(patch).every(([key, value]) => current[key as keyof AppSettings] === value))
      return;
    const settings = { ...current, ...patch };
    set({ settings, changed: { ...changed, ...patch } });
    scheduleSave();
  },
}));

// Al escribir en un campo (p. ej. un perfil de agente) se guarda una vez al terminar, no por tecla.
const SAVE_DELAY_MS = 300;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function flushSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!hasBackend()) return;
  const { settings } = useSettingsStore.getState();
  saveSettings(serializeSettings(settings)).catch((error: unknown) =>
    console.warn("save_settings", error),
  );
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
}

// Si la ventana se cierra con un guardado pendiente, sale enseguida.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (saveTimer) flushSave();
  });
}
