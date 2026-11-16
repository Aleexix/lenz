import type { Terminal } from "@xterm/xterm";
import { savePastedImage } from "@/lib/ipc";
import { isMac } from "@/lib/platform";

type ExtrasOptions = {
  /** Se llama con cada uso: teclas, mouse, entrada o salida de la terminal. */
  onActivity?: () => void;
  /** Aviso corto para el usuario (copiado, error al pegar…). */
  notify: (text: string) => void;
};

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** Comillas si la ruta tiene espacios, para que el agente la lea como un solo argumento. */
const quotePath = (path: string) => (/\s/.test(path) ? `"${path}"` : path);

/**
 * Portapapeles y actividad para una terminal del lienzo:
 * - Copiar: `Mod+C` con texto seleccionado (sin selección, `Ctrl+C` sigue interrumpiendo) o `Ctrl+Shift+C`.
 * - Pegar texto: `Mod+V` o `Ctrl+Shift+V`.
 * - Pegar una imagen: se guarda en un archivo temporal y se pega su ruta (los agentes la adjuntan).
 * Devuelve la función que lo desmonta.
 */
export function attachTerminalExtras(term: Terminal, { onActivity, notify }: ExtrasOptions) {
  const copySelection = () => {
    const text = term.getSelection();
    if (!text) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        term.clearSelection();
        notify("Copiado");
      })
      .catch(() => notify("No se pudo copiar al portapapeles"));
  };

  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown") return true;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const key = e.key.toLowerCase();
    const shiftCombo = e.ctrlKey && e.shiftKey;
    if (key === "c" && ((mod && term.hasSelection()) || shiftCombo)) {
      e.preventDefault();
      copySelection();
      return false;
    }
    // `false` sin preventDefault: xterm no manda ^V y el navegador dispara el evento `paste`.
    if (key === "v" && (mod || shiftCombo)) return false;
    return true;
  });

  const element = term.element;
  const onPaste = (e: ClipboardEvent) => {
    const data = e.clipboardData;
    if (!data || data.getData("text/plain")) return; // Con texto, pega xterm normalmente.
    const item = Array.from(data.items).find((i) => i.kind === "file" && i.type in IMAGE_EXT);
    const file = item?.getAsFile();
    if (!item || !file) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    notify("Pegando imagen…");
    file
      .arrayBuffer()
      .then((buffer) => savePastedImage(new Uint8Array(buffer), IMAGE_EXT[item.type] ?? "png"))
      .then((path) => {
        term.paste(`${quotePath(path)} `);
        term.focus();
        notify("Imagen pegada");
      })
      .catch(() => notify("No se pudo pegar la imagen (necesita la app de escritorio)"));
  };
  const touch = () => onActivity?.();

  element?.addEventListener("paste", onPaste, true);
  element?.addEventListener("pointerdown", touch);
  element?.addEventListener("wheel", touch, { passive: true });
  const input = term.onData(touch);
  const output = term.onWriteParsed(touch);

  return () => {
    element?.removeEventListener("paste", onPaste, true);
    element?.removeEventListener("pointerdown", touch);
    element?.removeEventListener("wheel", touch);
    input.dispose();
    output.dispose();
  };
}

/** Texto de la pantalla visible de la terminal (sin colores), para la vista en reposo. */
export function screenText(term: Terminal): string {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let i = 0; i < term.rows; i++) {
    lines.push(buffer.getLine(buffer.viewportY + i)?.translateToString(true) ?? "");
  }
  while (lines.length > 0 && !lines[lines.length - 1]?.trim()) lines.pop();
  return lines.join("\n");
}
