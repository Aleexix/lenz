import type { GitChange, GitStatus } from "@/lib/ipc";

/**
 * Qué archivo o carpeta del explorador tiene cambios de git, para pintar sus letras (M, U, A,
 * D, !) como VS Code. Las carpetas toman el cambio más importante de lo que tienen adentro.
 */
export type GitIndex = {
  files: Map<string, GitChange>;
  dirs: Map<string, GitChange>;
  /** Carpetas nuevas enteras (`?? docs/`): todo lo de adentro está sin seguir. */
  newDirs: string[];
};

/** Ruta comparable: con `/`, sin `/` al final y, en Windows (`C:/…`), en minúsculas. */
export function pathKey(path: string): string {
  const p = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}

/** Cuál de dos cambios se ve en una carpeta (el conflicto gana, lo nuevo pierde). */
const RANK: Record<GitChange, number> = {
  conflict: 4,
  modified: 3,
  deleted: 2,
  added: 1,
  untracked: 0,
};

export function buildGitIndex(status: GitStatus): GitIndex {
  const files = new Map<string, GitChange>();
  const dirs = new Map<string, GitChange>();
  const newDirs: string[] = [];
  const root = pathKey(status.root);
  const mark = (dir: string, change: GitChange) => {
    const current = dirs.get(dir);
    if (!current || RANK[change] > RANK[current]) dirs.set(dir, change);
  };
  for (const { path, change } of status.files) {
    const isDir = path.endsWith("/");
    const key = pathKey(`${root}/${path}`);
    // Una carpeta nueva entera (`docs/`) se pinta como carpeta, con todo lo de adentro.
    if (isDir) {
      mark(key, change);
      newDirs.push(key);
    } else {
      files.set(key, change);
    }
    // Las carpetas de arriba, hasta la raíz.
    let parent = key.slice(0, key.lastIndexOf("/"));
    while (parent.length > root.length) {
      mark(parent, change);
      parent = parent.slice(0, parent.lastIndexOf("/"));
    }
  }
  return { files, dirs, newDirs };
}

/** Cambio de un archivo; si está dentro de una carpeta nueva entera, es "sin seguir". */
export function fileChange(index: GitIndex, path: string): GitChange | null {
  const key = pathKey(path);
  return (
    index.files.get(key) ??
    (index.newDirs.some((dir) => key.startsWith(`${dir}/`)) ? "untracked" : null)
  );
}

/** Cambio de una carpeta (o de una carpeta dentro de una carpeta nueva entera). */
export function dirChange(index: GitIndex, path: string): GitChange | null {
  const key = pathKey(path);
  return (
    index.dirs.get(key) ??
    (index.newDirs.some((dir) => key.startsWith(`${dir}/`)) ? "untracked" : null)
  );
}

/**
 * Color de cada cambio: los de VS Code (oscuro), que la gente ya reconoce. Literales a propósito:
 * no son colores de la marca de Lenz.
 */
export const GIT_COLOR: Record<GitChange, string> = {
  modified: "#e2c08d",
  added: "#73c991",
  untracked: "#73c991",
  deleted: "#ff6b7d",
  conflict: "#ff6b7d",
};

/** Letra que muestra el explorador. */
export const GIT_LETTER: Record<GitChange, string> = {
  modified: "M",
  added: "A",
  untracked: "U",
  deleted: "D",
  conflict: "!",
};
