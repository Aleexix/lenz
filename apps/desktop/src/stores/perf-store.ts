import { create } from "zustand";

type PerfState = {
  /**
   * El medidor de rendimiento está a la vista. Es una herramienta de diagnóstico de la sesión, no
   * una preferencia: no se guarda y empieza apagado cada vez que se abre la app.
   */
  open: boolean;
  setOpen: (open: boolean) => void;
};

export const usePerfStore = create<PerfState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
