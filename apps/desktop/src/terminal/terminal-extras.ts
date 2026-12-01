import { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { t } from "@/i18n/i18n";
import { savePastedImage } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import { resolveAppearance, xtermTheme } from "@/settings/apply-appearance";
import type { AppSettings } from "@/settings/persistence";
import { useSettingsStore } from "@/stores/settings-store";
import { terminalScale } from "./render-scale";

type ExtrasOptions = {
  /** Se llama con cada uso: teclas, mouse, entrada o salida de la terminal. */
  onActivity?: () => void;
  /** Aviso corto para el usuario (copiado, error al pegar…). */
  notify: (text: string) => void;
  /** El programa pidió atención: campana (BEL) o notificación por OSC 9 / OSC 777. */
  onAttention?: () => void;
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
export function attachTerminalExtras(
  term: Terminal,
  { onActivity, notify, onAttention }: ExtrasOptions,
) {
  const copySelection = () => {
    const text = term.getSelection();
    if (!text) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        term.clearSelection();
        notify(t().canvas.terminal.copied);
      })
      .catch(() => notify(t().canvas.terminal.copyFailed));
  };

  term.attachCustomKeyEventHandler((e) => {
    // Shift+Enter: salto de línea sin enviar. Una terminal manda lo mismo (\r) con o sin Shift, así
    // que se envía Alt+Enter (ESC + \r), que Claude Code y otros agentes de CLI toman como nueva
    // línea. Se cortan también keypress/keyup: si no, xterm mandaría además el \r del Enter.
    if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.type === "keydown") {
        e.preventDefault();
        term.input("\x1b\r");
      }
      return false;
    }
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
    notify(t().canvas.terminal.pastingImage);
    file
      .arrayBuffer()
      .then((buffer) => savePastedImage(new Uint8Array(buffer), IMAGE_EXT[item.type] ?? "png"))
      .then((path) => {
        term.paste(`${quotePath(path)} `);
        term.focus();
        notify(t().canvas.terminal.imagePasted);
      })
      .catch(() => notify(t().canvas.terminal.pasteFailed));
  };
  const touch = () => onActivity?.();

  element?.addEventListener("paste", onPaste, true);
  element?.addEventListener("pointerdown", touch);
  element?.addEventListener("wheel", touch, { passive: true });
  const input = term.onData(touch);
  const output = term.onWriteParsed(touch);

  // Ajustes de Apariencia y de Terminal: se aplican en vivo a las terminales abiertas.
  const fit = new FitAddon();
  term.loadAddon(fit);
  const applySettings = (settings: AppSettings, prev?: AppSettings) => {
    if (!prev || settings.theme !== prev.theme || settings.accent !== prev.accent) {
      term.options.theme = xtermTheme(resolveAppearance(settings));
    }
    term.options.cursorStyle = settings.cursorStyle;
    term.options.scrollback = settings.scrollback;
    // En el lienzo, la letra va multiplicada por el zoom para verse nítida (render-scale.ts).
    const size = settings.terminalFontSize * terminalScale(term);
    if (term.options.fontSize !== size) {
      const fontChanged = !prev || settings.terminalFontSize !== prev.terminalFontSize;
      term.options.fontSize = size;
      if (!fontChanged) return;
      // Otra fuente = otras columnas y filas: se reajusta y xterm avisa al daemon.
      try {
        fit.fit();
      } catch {
        // Terminal sin tamaño todavía (oculta): se ajusta sola al aparecer.
      }
    }
  };
  applySettings(useSettingsStore.getState().settings);
  const stopSettings = useSettingsStore.subscribe((s, prev) => {
    if (s.settings !== prev.settings) applySettings(s.settings, prev.settings);
  });

  // Copiar al seleccionar (Ajustes > Terminal).
  const selection = term.onSelectionChange(() => {
    if (!useSettingsStore.getState().settings.copyOnSelect) return;
    const text = term.getSelection();
    if (text) void navigator.clipboard.writeText(text).catch(() => {});
  });

  const attention = () => onAttention?.();
  const bell = term.onBell(attention);
  // OSC 9 es notificación (iTerm2), salvo `9;4;…`, que es la barra de progreso (ConEmu).
  const osc9 = term.parser.registerOscHandler(9, (data) => {
    if (!data.startsWith("4;")) attention();
    return true;
  });
  const osc777 = term.parser.registerOscHandler(777, (data) => {
    if (data.startsWith("notify;")) attention();
    return true;
  });

  return () => {
    element?.removeEventListener("paste", onPaste, true);
    element?.removeEventListener("pointerdown", touch);
    element?.removeEventListener("wheel", touch);
    input.dispose();
    output.dispose();
    stopSettings();
    selection.dispose();
    bell.dispose();
    osc9.dispose();
    osc777.dispose();
  };
}
