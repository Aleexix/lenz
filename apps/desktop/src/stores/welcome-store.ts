import { create } from "zustand";

type WelcomeState = {
  /** La bienvenida está a la vista (solo la primera vez que se abre Lenz). */
  open: boolean;
  show: () => void;
  close: () => void;
};

/** Estado de UI de la bienvenida. Si ya se vio lo guarda `settings.welcomed`. */
export const useWelcomeStore = create<WelcomeState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));
