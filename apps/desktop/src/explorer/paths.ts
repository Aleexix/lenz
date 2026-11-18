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
