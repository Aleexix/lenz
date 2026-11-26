/**
 * Fondos incluidos con la app (Ajustes › Lienzo), ordenados por grupo. Cada uno trae la imagen
 * (2048 a 2560 px de ancho, 16:9) y una miniatura de 384 × 216 con el mismo nombre en `thumbs/`.
 * Al elegir uno se manda al daemon como si fuera un archivo propio. Los nombres visibles de cada
 * fondo y grupo están en `i18n` (`settings.canvas.presetNames` y `presetGroups`).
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

/** Grupos en el orden en que se muestran; dentro de cada uno, los fondos en ese orden. */
const GROUPS = {
  space: ["black-hole-planets", "light-ring", "solar-system", "saturn"],
  skies: ["train-at-dusk", "red-sun-mountains", "green-hill"],
  antiquity: [
    "golden-library",
    "columns-milky-way",
    "blue-pantheon",
    "stone-aqueduct",
    "statue-pool",
    "helmet-in-sand",
    "amber-colosseum",
    "colossus-harbor",
    "equestrian-statue",
    "violet-crypt",
  ],
  illustrations: ["creation-hands", "violet-hands", "green-wings", "hokages"],
} as const;

export type BackgroundGroupId = keyof typeof GROUPS | "other";
export type BackgroundPreset = { id: string; url: string; thumb: string };
export type BackgroundGroup = { id: BackgroundGroupId; presets: BackgroundPreset[] };

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const ALL = new Map<string, BackgroundPreset>(
  Object.entries(FULL).map(([path, url]) => {
    const name = fileName(path);
    const thumb = Object.entries(THUMBS).find(([p]) => fileName(p) === name)?.[1] ?? url;
    const id = name.replace(/\.jpg$/, "");
    return [id, { id, url, thumb }];
  }),
);

function buildGroups(): BackgroundGroup[] {
  const placed = new Set<string>();
  const groups: BackgroundGroup[] = Object.entries(GROUPS).map(([id, ids]) => ({
    id: id as keyof typeof GROUPS,
    presets: ids.flatMap((presetId) => {
      const preset = ALL.get(presetId);
      if (!preset) return [];
      placed.add(presetId);
      return [preset];
    }),
  }));
  // Una imagen nueva que todavía no está en ningún grupo igual se muestra, al final.
  const rest = [...ALL.values()]
    .filter((p) => !placed.has(p.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (rest.length > 0) groups.push({ id: "other", presets: rest });
  return groups.filter((g) => g.presets.length > 0);
}

export const BACKGROUND_GROUPS: BackgroundGroup[] = buildGroups();

/** El fondo incluido como `File`, listo para `useCanvasBackgroundStore().set`. */
export async function presetFile(preset: BackgroundPreset): Promise<File> {
  const blob = await (await fetch(preset.url)).blob();
  return new File([blob], `${preset.id}.jpg`, { type: "image/jpeg" });
}
