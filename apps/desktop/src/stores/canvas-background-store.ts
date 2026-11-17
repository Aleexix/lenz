import { create } from "zustand";
import { type BackgroundProblem, backgroundProblem, imageType } from "@/canvas/background-image";
import { hasBackend, loadCanvasBackground, saveCanvasBackground } from "@/lib/ipc";

type Size = { width: number; height: number };

type CanvasBackgroundState = {
  /** `blob:` de la imagen, o `null` si no hay fondo. */
  url: string | null;
  /** Medidas reales de la imagen, para avisar si se va a ver borrosa. */
  size: Size | null;
  /** Trae la imagen guardada en el daemon. Se llama una vez al arrancar. */
  restore: () => Promise<void>;
  /** Usa `file` como fondo. Devuelve qué falló, o `null` si quedó puesta. */
  set: (file: File) => Promise<BackgroundProblem | "save" | null>;
  /** Quita el fondo. */
  clear: () => Promise<void>;
};

/** Medidas de la imagen; `null` si el navegador no la puede abrir. */
async function measure(blob: Blob): Promise<Size | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** Imagen de fondo del lienzo: una copia de la que guarda el daemon. */
export const useCanvasBackgroundStore = create<CanvasBackgroundState>((set, get) => {
  const show = async (bytes: Uint8Array<ArrayBuffer> | null) => {
    const type = bytes ? imageType(bytes) : null;
    const blob = bytes && type ? new Blob([bytes], { type }) : null;
    const size = blob ? await measure(blob) : null;
    const old = get().url;
    set({ url: blob && size ? URL.createObjectURL(blob) : null, size });
    if (old) URL.revokeObjectURL(old);
    return size !== null;
  };

  return {
    url: null,
    size: null,

    restore: async () => {
      if (!hasBackend()) return;
      try {
        await show(await loadCanvasBackground());
      } catch (error) {
        console.warn("load_canvas_background", error);
      }
    },

    set: async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const problem = backgroundProblem(bytes);
      if (problem) return problem;
      // El navegador tiene que poder abrirla antes de mandarla al daemon.
      const size = await measure(new Blob([bytes], { type: imageType(bytes) ?? "" }));
      if (!size) return "format";
      if (hasBackend()) {
        try {
          await saveCanvasBackground(bytes);
        } catch (error) {
          console.warn("save_canvas_background", error);
          return "save";
        }
      }
      await show(bytes);
      return null;
    },

    clear: async () => {
      if (hasBackend()) {
        try {
          await saveCanvasBackground(null);
        } catch (error) {
          console.warn("save_canvas_background", error);
          return;
        }
      }
      await show(null);
    },
  };
});
