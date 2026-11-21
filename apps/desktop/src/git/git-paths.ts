/**
 * Rutas del panel de git: git las da relativas a la raíz y con `/`; el editor usa rutas
 * absolutas con el separador del sistema (las del explorador).
 */

/** Nombre del archivo y la carpeta que lo contiene (`""` si está en la raíz). */
export function splitGitPath(path: string): { name: string; dir: string } {
  const clean = path.replace(/\/+$/, "");
  const cut = clean.lastIndexOf("/");
  return cut < 0
    ? { name: clean, dir: "" }
    : { name: clean.slice(cut + 1), dir: clean.slice(0, cut) };
}

/** Ruta absoluta de `relative` dentro de `base`, con el separador que ya usa `base`. */
export function absoluteGitPath(base: string, relative: string): string {
  const sep = base.includes("\\") ? "\\" : "/";
  const rel = relative.replace(/\//g, sep);
  return base.endsWith(sep) ? `${base}${rel}` : `${base}${sep}${rel}`;
}
