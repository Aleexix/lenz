/**
 * Propiedades del frontmatter de una nota (el bloque entre `---` al principio, como en Obsidian).
 * Solo se toca la línea de la propiedad: el resto del archivo queda igual, con sus saltos de línea.
 */

const NEEDS_QUOTES = /[:#[\]{},&*!|>'"%@`]|^\s|\s$/;

const quote = (value: string) =>
  NEEDS_QUOTES.test(value) ? `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : value;

/**
 * Pone `key: value` en el frontmatter de `text` (lo crea si no hay), o quita la propiedad con
 * `value = null` (y el bloque entero si queda vacío). `aliases` son otras formas de la misma
 * clave que también se reemplazan (p. ej. `zone` para `zona`). No distingue mayúsculas.
 */
export function setFrontmatterProperty(
  text: string,
  key: string,
  value: string | null,
  aliases: string[] = [],
): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const body = bom ? text.slice(1) : text;
  const lines = body.split(/\r?\n/);
  const names = new Set([key, ...aliases].map((k) => k.toLowerCase()));
  const line = value === null ? null : `${key}: ${quote(value)}`;

  const end =
    lines[0]?.trimEnd() === "---" ? lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---") : -1;
  if (end < 0) {
    // Sin frontmatter: se crea arriba (si hay algo que poner).
    if (line === null) return text;
    return `${bom}---${eol}${line}${eol}---${eol}${body}`;
  }

  const inside = lines.slice(1, end);
  const at = inside.findIndex((l) => {
    const colon = l.indexOf(":");
    return colon > 0 && !/^\s/.test(l) && names.has(l.slice(0, colon).trim().toLowerCase());
  });
  if (at >= 0) {
    // Quita también una lista en bloque debajo (`zona:` y luego `  - Ideas`).
    let span = 1;
    while (at + span < inside.length && /^\s+-\s/.test(inside[at + span] ?? "")) span += 1;
    inside.splice(at, span, ...(line === null ? [] : [line]));
  } else if (line !== null) {
    inside.push(line);
  } else {
    return text;
  }

  const rest = lines.slice(end + 1);
  if (inside.length === 0) return bom + rest.join(eol);
  return bom + ["---", ...inside, "---", ...rest].join(eol);
}
