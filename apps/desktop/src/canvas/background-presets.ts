/**
 * Fondos incluidos con la app (Ajustes › Lienzo). Cada uno trae la imagen a 2560 × 1440 y una
 * miniatura. Al elegir uno se manda al daemon como si fuera un archivo propio.
 */
const FULL = import.meta.glob<string>("/src/assets/backgrounds/*.jpg", {
  eager: true,
  query: "?url",
  import: "default",
});
const THUMBS = import.meta.glob<string>("/src/assets/backgrounds/thumbs/*.jpg", {
  eager: true,
  query: "?url",
  import: "default",
});

export type BackgroundPreset = { id: string; url: string; thumb: string };

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export const BACKGROUND_PRESETS: BackgroundPreset[] = Object.entries(FULL)
  .map(([path, url]) => {
    const name = fileName(path);
    const thumb = Object.entries(THUMBS).find(([p]) => fileName(p) === name)?.[1] ?? url;
    return { id: name.replace(/\.jpg$/, ""), url, thumb };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

/** El fondo incluido como `File`, listo para `useCanvasBackgroundStore().set`. */
export async function presetFile(preset: BackgroundPreset): Promise<File> {
  const blob = await (await fetch(preset.url)).blob();
  return new File([blob], `${preset.id}.jpg`, { type: "image/jpeg" });
}
