import { create } from "zustand";
import type { Messages } from "@/i18n/i18n";

export type SettingsSectionId = keyof Messages["settings"]["sections"];

type SettingsDialogState = {
  /** El modal de Ajustes está abierto (flota sobre la vista en la que se estaba). */
  open: boolean;
  /** Sección elegida: se recuerda al cerrar y volver a abrir. */
  section: SettingsSectionId;
  /** Abre Ajustes, en `section` si se indica. */
  show: (section?: SettingsSectionId) => void;
  close: () => void;
  toggle: () => void;
  setSection: (section: SettingsSectionId) => void;
};

/** Estado de UI del modal de Ajustes (no es estado del dominio). */
export const useSettingsDialog = create<SettingsDialogState>((set) => ({
  open: false,
  section: "general",
  show: (section) => set((s) => ({ open: true, section: section ?? s.section })),
  close: () => set({ open: false }),
  toggle: () => set((s) => ({ open: !s.open })),
  setSection: (section) => set({ section }),
}));
