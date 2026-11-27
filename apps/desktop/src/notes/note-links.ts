import type { NoteLink } from "@/lib/ipc";
import { nameOf, noteTitle, parentOf } from "./note-paths";

/**
 * Enlaces entre notas, como en Obsidian: `[[destino]]`, `[[destino#sección|texto]]`,
 * `![[destino]]` (incrustada) y los de Markdown `[texto](ruta/relativa.md)`.
 *
 * El daemon lee los enlaces de todas las notas (`notes.rs`, para los entrantes); aquí se
 * resuelven, se escriben y se reescriben al renombrar. Mismas reglas que el lector del daemon:
 * nada dentro de bloques ni trozos de código.
 */

/** Un enlace encontrado en el texto, con su posición (para reescribirlo o decorarlo). */
export type LinkSpan = {
  /** Desde el primer `[` (o el `!`) hasta el último `]`/`)`. */
  from: number;
  to: number;
  /** Dónde está el destino dentro del texto (lo que se reemplaza al renombrar). */
  targetFrom: number;
  targetTo: number;
  /** Destino sin `#sección` ni `|alias`; en Markdown, decodificado. */
  target: string;
  /** `#sección` (sin el `#`), si tiene. */
  heading: string | null;
  /** Texto visible: el `|alias` o el texto del enlace Markdown. */
  alias: string | null;
  markdown: boolean;
  embed: boolean;
};

/** Rangos de código (bloques ``` y trozos `así`) donde los enlaces no cuentan. */
export function codeRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  let fence: string | null = null;
  let fenceStart = 0;
  let pos = 0;
  for (const line of text.split("\n")) {
    const start = pos;
    pos += line.length + 1;
    const marker = /^\s*(```|~~~)/.exec(line)?.[1] ?? null;
    if (fence) {
      if (marker === fence) {
        ranges.push([fenceStart, start + line.length]);
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = marker;
      fenceStart = start;
      continue;
    }
    const inline = /`[^`\n]*`/g;
    for (let m = inline.exec(line); m; m = inline.exec(line)) {
      ranges.push([start + m.index, start + m.index + m[0].length]);
    }
  }
  if (fence) ranges.push([fenceStart, text.length]);
  return ranges;
}

const inside = (ranges: [number, number][], pos: number) =>
  ranges.some(([a, b]) => pos >= a && pos < b);

const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Todos los enlaces del texto, en orden. */
export function findLinks(text: string): LinkSpan[] {
  const code = codeRanges(text);
  const out: LinkSpan[] = [];
  const wiki = /(!?)\[\[([^[\]\n]+?)\]\]/g;
  for (let m = wiki.exec(text); m; m = wiki.exec(text)) {
    if (inside(code, m.index)) continue;
    const inner = m[2] ?? "";
    const bar = inner.indexOf("|");
    const ref = bar < 0 ? inner : inner.slice(0, bar);
    const hash = ref.indexOf("#");
    const rawTarget = hash < 0 ? ref : ref.slice(0, hash);
    const target = rawTarget.trim();
    if (!target) continue;
    const embed = m[1] === "!";
    const targetFrom = m.index + (embed ? 3 : 2) + rawTarget.indexOf(target);
    out.push({
      from: m.index,
      to: m.index + m[0].length,
      targetFrom,
      targetTo: targetFrom + target.length,
      target,
      heading: hash < 0 ? null : ref.slice(hash + 1).trim() || null,
      alias: bar < 0 ? null : inner.slice(bar + 1).trim() || null,
      markdown: false,
      embed,
    });
  }
  const md = /(!?)\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)(\s+"[^"\n]*")?\)/g;
  for (let m = md.exec(text); m; m = md.exec(text)) {
    if (inside(code, m.index)) continue;
    const rawDest = m[3] ?? "";
    const angled = rawDest.startsWith("<");
    const dest = angled ? rawDest.slice(1, -1) : rawDest;
    const hash = dest.indexOf("#");
    const path = hash < 0 ? dest : dest.slice(0, hash);
    if (!path || path.includes(":") || path.startsWith("/")) continue;
    const target = safeDecode(path);
    if (!/\.md$/i.test(target)) continue;
    const destFrom = m.index + m[0].indexOf(`](${rawDest}`) + 2 + (angled ? 1 : 0);
    out.push({
      from: m.index,
      to: m.index + m[0].length,
      targetFrom: destFrom,
      targetTo: destFrom + path.length,
      target,
      heading: hash < 0 ? null : safeDecode(dest.slice(hash + 1)),
      alias: m[2] || null,
      markdown: true,
      embed: m[1] === "!",
    });
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Extensiones de adjuntos: `![[foto.png]]` no es un enlace a una nota. */
const ATTACHMENT =
  /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov|canvas|excalidraw)$/i;

export const isAttachment = (target: string) => ATTACHMENT.test(target);

const stripMd = (path: string) => path.replace(/\.md$/i, "");

/** Ruta relativa normalizada (`a/./b/../c.md` → `a/c.md`); `null` si se sale de la bóveda. */
export function normalizeRelative(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.length ? parts.join("/") : null;
}

/** Ruta de `to` relativa a la carpeta `fromDir` (`""` es la raíz), con `/`. */
export function relativeTo(fromDir: string, to: string): string {
  const from = fromDir ? fromDir.split("/") : [];
  const target = to.split("/");
  let common = 0;
  while (common < from.length && common < target.length - 1 && from[common] === target[common])
    common += 1;
  return [...Array(from.length - common).fill(".."), ...target.slice(common)].join("/");
}

/**
 * Resuelve enlaces contra las notas de la bóveda, como Obsidian: `[[Nombre]]` es la nota que se
 * llama así (sin distinguir mayúsculas); con carpeta (`[[a/Nombre]]`), la que termina en esa
 * ruta. Si hay varias, gana la de la misma carpeta y después la de ruta más corta.
 */
export class LinkResolver {
  readonly notes: string[];
  private byName = new Map<string, string[]>();
  private byPath = new Map<string, string>();

  constructor(notes: string[]) {
    this.notes = notes;
    for (const path of notes) {
      const key = noteTitle(path).toLowerCase();
      const list = this.byName.get(key);
      if (list) list.push(path);
      else this.byName.set(key, [path]);
      this.byPath.set(stripMd(path).toLowerCase(), path);
    }
  }

  has(path: string): boolean {
    return this.byPath.get(stripMd(path).toLowerCase()) === path;
  }

  /** La nota a la que lleva un enlace escrito en `source`, o `null` si no existe. */
  resolve(link: Pick<NoteLink, "target" | "markdown">, source: string): string | null {
    if (link.markdown) {
      const joined = normalizeRelative(
        parentOf(source) ? `${parentOf(source)}/${link.target}` : link.target,
      );
      return joined ? (this.byPath.get(stripMd(joined).toLowerCase()) ?? null) : null;
    }
    const target = stripMd(link.target.trim().replace(/\\/g, "/")).replace(/^\/+/, "");
    if (!target) return null;
    const lower = target.toLowerCase();
    const exact = this.byPath.get(lower);
    if (exact) return exact;
    const candidates = (this.byName.get(nameOf(lower)) ?? []).filter(
      (p) => !lower.includes("/") || stripMd(p).toLowerCase().endsWith(`/${lower}`),
    );
    return pickClosest(candidates, source);
  }

  /** Cómo se escribe el enlace más corto a `path`: el nombre, o la ruta si el nombre se repite. */
  shortest(path: string): string {
    const title = noteTitle(path);
    const same = this.byName.get(title.toLowerCase()) ?? [];
    return same.length <= 1 ? title : stripMd(path);
  }
}

function pickClosest(candidates: string[], source: string): string | null {
  if (candidates.length <= 1) return candidates[0] ?? null;
  const dir = parentOf(source);
  const sameDir = candidates.find((p) => parentOf(p) === dir);
  if (sameDir) return sameDir;
  return (
    [...candidates].sort(
      (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
    )[0] ?? null
  );
}

/**
 * Reescribe los enlaces de una nota después de mover o renombrar notas. `move` dice dónde quedó
 * cada nota (la misma ruta si no se movió). Solo se tocan los enlaces que dejarían de llevar a
 * su nota; el resto queda como el usuario lo escribió. Devuelve el texto nuevo y cuántos cambió.
 */
export function rewriteLinks(
  text: string,
  sourceBefore: string,
  sourceAfter: string,
  before: LinkResolver,
  after: LinkResolver,
  move: (path: string) => string,
): { text: string; changed: number } {
  let out = "";
  let last = 0;
  let changed = 0;
  for (const link of findLinks(text)) {
    const was = before.resolve(link, sourceBefore);
    if (!was) continue;
    const now = move(was);
    if (after.resolve(link, sourceAfter) === now) continue;
    const replacement = link.markdown
      ? encodeLinkPath(relativeTo(parentOf(sourceAfter), now))
      : after.shortest(now);
    out += text.slice(last, link.targetFrom) + replacement;
    last = link.targetTo;
    changed += 1;
  }
  return { text: out + text.slice(last), changed };
}

/** Ruta para un enlace Markdown: los espacios y lo raro van escapados, las `/` no. */
export const encodeLinkPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
