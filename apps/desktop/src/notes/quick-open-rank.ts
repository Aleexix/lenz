import type { NoteEntry } from "@/lib/ipc";
import { noteTitle } from "./note-paths";

/** Un resultado del buscador rápido: la nota y qué letras de su título coinciden. */
export type QuickResult = { path: string; score: number; marks: number[] };

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Busca `query` dentro del título: primero como texto seguido y, si no, letra por letra (así
 * «hdr» encuentra «Hoja de ruta»). Sin tildes ni mayúsculas. Suma puntos si empieza igual, si
 * las letras caen al inicio de una palabra y si están juntas; si no aparece en el título, se
 * prueba con la carpeta (puntúa menos). Devuelve `null` si no coincide.
 */
export function matchNote(path: string, query: string): QuickResult | null {
  const title = noteTitle(path);
  const q = fold(query.trim());
  if (!q) return { path, score: 0, marks: [] };
  const hay = fold(title);
  const at = hay.indexOf(q);
  if (at >= 0) {
    const wordStart = at === 0 || /[\s\-_./]/.test(hay[at - 1] ?? "");
    const score = 100 + (at === 0 ? 50 : 0) + (wordStart ? 20 : 0) - title.length * 0.1;
    return { path, score, marks: Array.from({ length: q.length }, (_, i) => at + i) };
  }
  const marks: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const i = hay.indexOf(ch, from);
    if (i < 0) {
      // Puede estar en la carpeta: «lenz ideas» → Proyectos/Lenz/Ideas.
      return fold(path).includes(q) ? { path, score: 10 - path.length * 0.1, marks: [] } : null;
    }
    const prev = hay[i - 1] ?? " ";
    score += /[\s\-_./]/.test(prev) || i === 0 ? 8 : 0;
    score += marks.length && marks[marks.length - 1] === i - 1 ? 5 : 0;
    score -= (i - from) * 0.5;
    marks.push(i);
    from = i + 1;
  }
  return { path, score: 40 + score - title.length * 0.1, marks };
}

/** Las notas ordenadas para el buscador. Sin texto, las modificadas hace menos primero. */
export function rankNotes(entries: NoteEntry[], query: string): QuickResult[] {
  const notes = entries.filter((e) => !e.isDir);
  if (!query.trim()) {
    return [...notes]
      .sort((a, b) => b.modified - a.modified)
      .map((e) => ({ path: e.path, score: 0, marks: [] }));
  }
  return notes
    .map((e) => matchNote(e.path, query))
    .filter((r): r is QuickResult => r !== null)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}
