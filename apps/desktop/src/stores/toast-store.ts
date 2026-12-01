import { create } from "zustand";

/** `at`: cuándo se pidió (ms), para no repetirlo al montar otra vista con su propio `<Toast>`. */
type Toast = { id: number; text: string; at: number };

type ToastState = {
  /** Último aviso; `id` cambia en cada uno, así se vuelve a mostrar aunque el texto se repita. */
  toast: Toast | null;
};

/** Avisos cortos de la app (copiado, error al pegar, deshacer…). Solo interfaz. */
export const useToastStore = create<ToastState>(() => ({ toast: null }));

let seq = 0;

/** Muestra un aviso corto (`components/ui/Toast.tsx` lo dibuja unos segundos). */
export const showToast = (text: string) =>
  useToastStore.setState({ toast: { id: ++seq, text, at: Date.now() } });
