import changelog from "../../../../CHANGELOG.md?raw";

/** Un grupo de novedades (`### Nuevo`, `### Mejoras`…); `title` es `null` si van sueltas. */
export type NotesGroup = { title: string | null; items: string[] };

/** Las novedades de una versión. */
export type ReleaseNotes = { version: string; groups: NotesGroup[] };

/**
 * Lee las viñetas de un texto de novedades (una sección del CHANGELOG o el cuerpo del release,
 * que es la misma sección). Lo que no es `### Grupo` o `- viñeta` se ignora, como el enlace de
 * descarga que agrega el release.
 */
export function parseNotes(text: string): NotesGroup[] {
  const groups: NotesGroup[] = [];
  let current: NotesGroup | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^###\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      current = { title: heading[1].trim(), items: [] };
      groups.push(current);
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (!item?.[1]) continue;
    if (!current) {
      current = { title: null, items: [] };
      groups.push(current);
    }
    current.items.push(item[1].trim());
  }
  return groups.filter((g) => g.items.length > 0);
}

/** Todas las versiones del CHANGELOG, de la más nueva a la más vieja. */
export function parseChangelog(markdown: string): ReleaseNotes[] {
  const out: ReleaseNotes[] = [];
  const sections = markdown.split(/^##\s+(?!#)/m).slice(1);
  for (const section of sections) {
    const [head = "", ...body] = section.split(/\r?\n/);
    const version = /^v?(\d+\.\d+\.\d+)/.exec(head.trim())?.[1];
    if (!version) continue;
    const groups = parseNotes(body.join("\n"));
    if (groups.length > 0) out.push({ version, groups });
  }
  return out;
}

/** Las novedades de las versiones que trae esta app (del CHANGELOG del repo). */
export const RELEASES: ReleaseNotes[] = parseChangelog(changelog);

/** Las novedades de `version`, o `null` si no tiene. */
export const notesFor = (version: string): ReleaseNotes | null =>
  RELEASES.find((r) => r.version === version.replace(/^v/, "")) ?? null;
