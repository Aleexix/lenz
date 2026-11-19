/** Imagen de fondo del lienzo: formatos, límites y medidas recomendadas. */

/** Tope de tamaño (el mismo que valida el daemon). */
export const MAX_BACKGROUND_BYTES = 12 * 1024 * 1024;

/** Formatos aceptados, para el `accept` del selector de archivos. */
export const BACKGROUND_ACCEPT = "image/png,image/jpeg,image/webp";

export type Sharpness = "sharp" | "soft" | "blurry";

/** Medidas en píxeles. */
type Size = { width: number; height: number };

/**
 * Qué tan nítida se verá la imagen como fondo en una pantalla de `screen` píxeles reales
 * (ancho y alto ya multiplicados por `devicePixelRatio`). El fondo cubre la pantalla entera,
 * así que se estira lo que haga falta para tapar el lado más corto.
 */
export function backgroundSharpness(image: Size, screen: Size) {
  const stretch = Math.max(screen.width / image.width, screen.height / image.height);
  const level: Sharpness = stretch <= 1.1 ? "sharp" : stretch <= 1.6 ? "soft" : "blurry";
  return { stretch, level };
}

/** Píxeles reales de la pantalla donde está la ventana. */
export function screenPixels(): Size {
  const dpr = window.devicePixelRatio || 1;
  return {
    width: Math.round(window.screen.width * dpr),
    height: Math.round(window.screen.height * dpr),
  };
}

/** Atenuar (en %) y desenfocar (en px) que se pueden elegir. */
export const BACKGROUND_LIMITS = {
  dim: { min: 0, max: 80, step: 10 },
  blur: { min: 0, max: 12, step: 2 },
} as const;

type BackgroundType = "image/png" | "image/jpeg" | "image/webp";

/** Formato según los primeros bytes (como lo reconoce el daemon), o `null` si no se acepta. */
export function imageType(bytes: Uint8Array): BackgroundType | null {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type BackgroundProblem = "format" | "tooBig";

/** Qué impide usar estos bytes como fondo, o `null` si sirven. */
export function backgroundProblem(bytes: Uint8Array): BackgroundProblem | null {
  if (!imageType(bytes)) return "format";
  if (bytes.byteLength > MAX_BACKGROUND_BYTES) return "tooBig";
  return null;
}
