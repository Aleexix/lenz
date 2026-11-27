import type { NoteEntry } from "@/lib/ipc";

/**
 * Rutas de la bóveda de notas. Dentro de la UI cada nota se identifica por su ruta relativa a la
 * bóveda, siempre con `/` (como las manda el daemon). Solo al hablar con el daemon se arma la
 * absoluta, con el separador que ya usa la carpeta de la bóveda (`\` en Windows, `/` en macOS).
 */

const separatorOf = (path: string): string => (path.includes("\\") ? "\\" : "/");

/** Ruta absoluta de `relative` (con `/`) dentro de `vault`. `""` es la bóveda misma. */
export function absolutePath(vault: string, relative: string): string {
  if (!relative) return vault;
  const sep = separatorOf(vault);
  const tail = relative.split("/").join(sep);
  return vault.endsWith(sep) ? `${vault}${tail}` : `${vault}${sep}${tail}`;
}

/** Carpeta que contiene `relative` (`""` si está en la raíz de la bóveda). */
export function parentOf(relative: string): string {
  const slash = relative.lastIndexOf("/");
  return slash < 0 ? "" : relative.slice(0, slash);
}

/** Último tramo de la ruta (`b.md` de `a/b.md`). */
export function nameOf(relative: string): string {
  return relative.slice(relative.lastIndexOf("/") + 1);
}

/** Nombre sin la extensión `.md` (lo que se muestra de una nota). */
export function noteTitle(relative: string): string {
  return nameOf(relative).replace(/\.md$/i, "");
}

export function joinRelative(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

/** ¿`path` es `dir` o está dentro de él? (`""` es la raíz: contiene todo.) */
export function isInside(path: string, dir: string): boolean {
  return dir === "" || path === dir || path.startsWith(`${dir}/`);
}

/** `path` con el tramo `from` (él mismo o una carpeta que lo contiene) cambiado por `to`. */
export function replacePrefix(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** Caracteres que Windows no acepta en un nombre (y `/`, que separa carpetas en macOS). */
const FORBIDDEN = /[\\/:*?"<>|]/;

/**
 * Nombre que escribió el usuario, ya limpio, o `null` si no sirve: vacío, `.`/`..`, con
 * caracteres prohibidos o con punto o espacio al final (Windows los quita en silencio).
 */
export function cleanName(raw: string): string | null {
  const name = raw.trim();
  if (!name || name === "." || name === ".." || FORBIDDEN.test(name)) return null;
  if (/[. ]$/.test(name) || name.startsWith(".")) return null;
  return name;
}

/** El nombre de archivo de una nota: le agrega `.md` si no lo tiene. */
export const noteFileName = (name: string) => (/\.md$/i.test(name) ? name : `${name}.md`);

/**
 * Un nombre que no esté tomado dentro de `dir`: `Sin título.md`, `Sin título 1.md`… Se compara
 * sin distinguir mayúsculas (Windows y macOS tampoco las distinguen).
 */
export function uniqueName(taken: Iterable<string>, dir: string, base: string, ext = ""): string {
  const used = new Set([...taken].map((p) => p.toLowerCase()));
  for (let n = 0; ; n += 1) {
    const name = n === 0 ? `${base}${ext}` : `${base} ${n}${ext}`;
    if (!used.has(joinRelative(dir, name).toLowerCase())) return name;
  }
}

/** Un nodo del árbol de notas. */
export type NoteNode = {
  path: string;
  name: string;
  isDir: boolean;
  /** Fecha de modificación de la nota (en carpetas, la de su nota más reciente). */
  modified: number;
  /** Notas que hay adentro, contando las subcarpetas (0 en las notas). */
  count: number;
  children: NoteNode[];
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Arma el árbol a partir de la lista plana del daemon. Las carpetas van primero, por nombre;
 * las notas, por nombre (orden natural: «nota 2» antes que «nota 10») o las más recientes primero.
 */
export function buildTree(entries: NoteEntry[], sort: "name" | "modified" = "name"): NoteNode[] {
  const root: NoteNode = { path: "", name: "", isDir: true, modified: 0, count: 0, children: [] };
  const dirs = new Map<string, NoteNode>([["", root]]);
  const dirFor = (path: string): NoteNode => {
    const known = dirs.get(path);
    if (known) return known;
    // Una carpeta que no vino en la lista (p. ej. se cortó por el tope) se crea igual.
    const node: NoteNode = {
      path,
      name: nameOf(path),
      isDir: true,
      modified: 0,
      count: 0,
      children: [],
    };
    dirs.set(path, node);
    dirFor(parentOf(path)).children.push(node);
    return node;
  };
  for (const entry of [...entries].sort((a, b) => a.path.length - b.path.length)) {
    if (entry.isDir) {
      dirFor(entry.path);
      continue;
    }
    dirFor(parentOf(entry.path)).children.push({
      path: entry.path,
      name: nameOf(entry.path),
      isDir: false,
      modified: entry.modified,
      count: 0,
      children: [],
    });
    // Cada carpeta de arriba suma la nota y se queda con la fecha más reciente.
    for (let dir = parentOf(entry.path); ; dir = parentOf(dir)) {
      const node = dirFor(dir);
      node.count += 1;
      node.modified = Math.max(node.modified, entry.modified);
      if (!dir) break;
    }
  }
  const order = (a: NoteNode, b: NoteNode) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sort === "modified" && !a.isDir && a.modified !== b.modified)
      return b.modified - a.modified;
    return collator.compare(
      a.isDir ? a.name : noteTitle(a.path),
      b.isDir ? b.name : noteTitle(b.path),
    );
  };
  const walk = (node: NoteNode) => {
    node.children.sort(order);
    for (const child of node.children) if (child.isDir) walk(child);
  };
  walk(root);
  return root.children;
}

/** Una fila del árbol ya aplanado, en el orden en que se ve. */
export type NoteRow = { node: NoteNode; depth: number };

export function flattenTree(nodes: NoteNode[], expanded: Record<string, boolean>): NoteRow[] {
  const rows: NoteRow[] = [];
  const walk = (list: NoteNode[], depth: number) => {
    for (const node of list) {
      rows.push({ node, depth });
      if (node.isDir && expanded[node.path]) walk(node.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return rows;
}
