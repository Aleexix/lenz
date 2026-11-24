/** Una línea de la vista de cambios: agregada, quitada, de contexto o el encabezado de un bloque. */
export type DiffLine = {
  kind: "add" | "del" | "ctx" | "hunk";
  /** Número de línea antes del cambio (`null` en las agregadas y en los encabezados). */
  old: number | null;
  /** Número de línea después del cambio (`null` en las quitadas y en los encabezados). */
  new: number | null;
  text: string;
};

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;

/**
 * Lee la salida de `git diff` de un archivo. Se salta la cabecera (`diff --git`, `index`, `---`,
 * `+++`) y la marca `\ No newline at end of file`.
 */
export function parseUnifiedDiff(diff: string): DiffLine[] {
  const lines: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (const raw of diff.replace(/\r\n/g, "\n").split("\n")) {
    const hunk = HUNK.exec(raw);
    if (hunk) {
      inHunk = true;
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      lines.push({ kind: "hunk", old: null, new: null, text: hunk[3] ?? "" });
      continue;
    }
    if (!inHunk || raw.startsWith("\\")) continue;
    const sign = raw[0];
    const text = raw.slice(1);
    if (sign === "+") lines.push({ kind: "add", old: null, new: newNo++, text });
    else if (sign === "-") lines.push({ kind: "del", old: oldNo++, new: null, text });
    else if (sign === " ") lines.push({ kind: "ctx", old: oldNo++, new: newNo++, text });
  }
  return lines;
}

/** Un archivo sin historia en git (nuevo): todas sus líneas aparecen como agregadas. */
export function allAdded(text: string): DiffLine[] {
  const body = text.replace(/\r\n/g, "\n").replace(/\n$/, "");
  return body.split("\n").map((line, i) => ({ kind: "add", old: null, new: i + 1, text: line }));
}
