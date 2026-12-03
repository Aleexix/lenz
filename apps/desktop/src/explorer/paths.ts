/**
 * Rutas que vienen del daemon (absolutas, con `\` en Windows y `/` en macOS). Se respeta el
 * separador que ya usa la ruta, así funciona igual en ambos sistemas.
 */

const separatorOf = (path: string): string => (path.includes("\\") ? "\\" : "/");

export function joinPath(dir: string, name: string): string {
  const sep = separatorOf(dir);
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Ruta de `path` relativa a `root`, siempre con `/` (así la entiende `claude` en `@ruta`).
 * Si no está dentro de `root`, devuelve la ruta completa.
 */
export function relativePath(root: string, path: string): string {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root);
  const p = norm(path);
  const caseInsensitive = /^[a-z]:\//i.test(r);
  const prefix = `${r}/`;
  const inside = caseInsensitive
    ? p.toLowerCase().startsWith(prefix.toLowerCase())
    : p.startsWith(prefix);
  return inside ? p.slice(prefix.length) : p;
}

/** Extensión en minúsculas, sin el punto (`""` si no tiene). */
export function extension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Carpeta que contiene `path` (la misma ruta si ya es la raíz). */
export function dirName(path: string): string {
  const sep = separatorOf(path);
  const trimmed = path.endsWith(sep) ? path.slice(0, -1) : path;
  const at = trimmed.lastIndexOf(sep);
  if (at < 0) return path;
  // `C:\archivo` → `C:\`; `/archivo` → `/`.
  return at === 0 || trimmed[at - 1] === ":" ? trimmed.slice(0, at + 1) : trimmed.slice(0, at);
}

/** Caracteres que Windows no acepta en un nombre (en macOS se evitan igual, por portabilidad). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: los de control tampoco se aceptan.
const INVALID_NAME = /[<>:"|?*\u0000-\u001f]/;

/**
 * Las partes de un nombre nuevo escrito en el explorador. Como en VS Code, `src/util.ts` crea
 * la carpeta `src` y adentro el archivo. `null` si no sirve: vacío, `.`/`..` o con caracteres
 * que el sistema no acepta.
 */
export function newEntryParts(input: string): string[] | null {
  const parts = input
    .trim()
    .split(/[\\/]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((p) => p === "." || p === ".." || INVALID_NAME.test(p) || /[. ]$/.test(p))) {
    return null;
  }
  return parts;
}

/** ¿`path` es `base` o está dentro de ella? */
export function isInside(path: string, base: string): boolean {
  if (path === base) return true;
  const sep = separatorOf(base);
  return path.startsWith(base.endsWith(sep) ? base : `${base}${sep}`);
}

/** `path` con `from` cambiado por `to` (si está dentro de `from`); si no, igual. */
export function rebasePath(path: string, from: string, to: string): string {
  return isInside(path, from) ? `${to}${path.slice(from.length)}` : path;
}
