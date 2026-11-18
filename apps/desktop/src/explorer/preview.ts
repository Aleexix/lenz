import DOMPurify from "dompurify";
import { Marked, type Tokens } from "marked";
import { extension } from "./paths";

/**
 * Vista previa del editor: qué archivos se pueden previsualizar, cómo resolver las rutas
 * relativas que aparecen en un Markdown y cómo convertirlo a HTML seguro.
 */

export type PreviewKind = "markdown" | "image";

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  avif: "image/avif",
};

const MARKDOWN = new Set(["md", "markdown", "mdx", "mdown", "mkd"]);

export function previewKind(path: string): PreviewKind | null {
  const ext = extension(path);
  if (MARKDOWN.has(ext)) return "markdown";
  if (ext in IMAGE_MIME) return "image";
  return null;
}

/** Tipo MIME de una imagen según su extensión (`null` si no es imagen). */
export const imageMime = (path: string): string | null => IMAGE_MIME[extension(path)] ?? null;

/** `true` si el enlace va a otro lado (web, correo…) y no a un archivo local. */
export function isExternal(href: string): boolean {
  // `C:/…` es una ruta de Windows, no un esquema.
  return /^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[a-z]:[\\/]/i.test(href);
}

/**
 * Ruta absoluta de un enlace relativo de un Markdown (`./img/logo.png`, `../README.md#uso`).
 * `/algo` se toma desde `root` (la carpeta abierta) si la hay. Devuelve `null` si el enlace es
 * externo o solo un ancla (`#uso`).
 */
export function resolveLocal(fileDir: string, href: string, root: string | null): string | null {
  const clean = href.split(/[?#]/)[0] ?? "";
  if (!clean || isExternal(href)) return null;
  let target: string;
  try {
    target = decodeURIComponent(clean);
  } catch {
    target = clean;
  }
  const sep = fileDir.includes("\\") ? "\\" : "/";
  let base: string;
  if (/^[a-z]:[\\/]/i.test(target) || (sep === "/" && target.startsWith("/") && !root)) {
    base = "";
  } else if (target.startsWith("/")) {
    base = root ?? fileDir;
    target = target.slice(1);
  } else {
    base = fileDir;
  }
  const parts = `${base}/${target}`.split(/[\\/]+/);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  const joined = out.join(sep);
  // En macOS/Linux la ruta absoluta empieza con `/`.
  return sep === "/" ? `/${joined}` : joined;
}

/** Carpeta que contiene un archivo. */
export function dirName(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : path;
}

/** Id de un título para los enlaces `#ancla` (como GitHub: minúsculas y guiones). */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Prefijo de los ids de los títulos (para que no choquen con otros ids de la app). */
export const HEADING_PREFIX = "lenz-md-";

const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    // Las imágenes locales no se cargan solas (la app no tiene acceso al disco): se marcan con
    // `data-lenz-src` y la vista previa las pide al daemon.
    image({ href, title, text }: Tokens.Image) {
      const alt = escapeAttr(text);
      const t = title ? ` title="${escapeAttr(title)}"` : "";
      if (isExternal(href) || href.startsWith("data:")) {
        return `<img src="${escapeAttr(href)}" alt="${alt}"${t}>`;
      }
      return `<img data-lenz-src="${escapeAttr(href)}" alt="${alt}"${t}>`;
    },
    heading({ tokens, depth }: Tokens.Heading) {
      const inner = this.parser.parseInline(tokens);
      return `<h${depth} id="${HEADING_PREFIX}${escapeAttr(slug(inner))}">${inner}</h${depth}>\n`;
    },
  },
});

/** Markdown → HTML limpio (sin scripts, sin manejadores de eventos). */
export function renderMarkdown(text: string): string {
  const html = marked.parse(text, { async: false }) as string;
  return DOMPurify.sanitize(html);
}
