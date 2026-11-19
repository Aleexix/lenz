import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import { t } from "@/i18n/i18n";
import { attachSession, resizeSession, writeInput } from "@/lib/ipc";
import { useSessionsStore } from "@/stores/sessions-store";
import { snapOffset } from "./pixel-snap";
import { terminalTheme } from "./theme";

type TerminalViewProps = {
  sessionId: string;
  onExit?: (code: number | null) => void;
  /**
   * Recibe la terminal ya montada para extenderla (portapapeles, actividad…).
   * Puede devolver una función de limpieza, que corre antes de destruirla.
   */
  onReady?: (term: Terminal) => (() => void) | undefined;
  /**
   * Avisa cuando la terminal se mueve en pantalla sin cambiar de tamaño (p. ej. al mover el
   * lienzo o el nodo), para volver a alinearla a los píxeles físicos. Devuelve cómo dejar de avisar.
   */
  onMove?: (moved: () => void) => () => void;
  /** Avisa la primera vez que el usuario escribe en la terminal. */
  onUserInput?: () => void;
  /** Es la terminal con el foco: lo recibe al montarse, al activarse y con cada `focusSignal`. */
  active?: boolean;
  /** Cambia para pedir que la terminal activa vuelva a tomar el foco. */
  focusSignal?: number;
  /**
   * Dibuja con WebGL. Cada terminal con WebGL ocupa un contexto de GPU y el webview tiene pocos:
   * las que no se ven lo apagan y usan el renderer DOM, que no gasta nada mientras están ocultas.
   */
  gpu?: boolean;
};

/**
 * Terminal xterm.js conectada a una sesión del daemon.
 * TODO(fase 2): pool de renderers WebGL y vista previa en `<pre>` (ARQUITECTURA.md §7.2).
 */
export function TerminalView({
  sessionId,
  onExit,
  onReady,
  onUserInput,
  onMove,
  active = false,
  focusSignal = 0,
  gpu = true,
}: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onUserInputRef = useRef(onUserInput);
  onUserInputRef.current = onUserInput;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      fontFamily: '"Geist Mono Variable", ui-monospace, monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: terminalTheme,
      // La terminal es siempre oscura, pero hay programas con tema claro (p. ej. Claude Code en
      // `light`) que pintan fondos claros con el texto por defecto: sin esto queda blanco sobre blanco.
      // xterm aclara u oscurece el texto lo justo para que se lea (4.5 = contraste AA).
      minimumContrastRatio: 4.5,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    // Oculta (`display: none`) mide 0: no se ajusta hasta que vuelva a verse.
    const fitNow = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) fit.fit();
    };
    fitNow();

    let disposed = false;
    let detach: (() => Promise<void>) | null = null;

    attachSession(sessionId, (event) => {
      if (event.kind === "snapshot") {
        term.reset();
        term.write(event.data);
      } else if (event.kind === "output") {
        term.write(event.data);
      } else {
        term.write(`\r\n\x1b[2m${t().terminal.processExited(event.code)}\x1b[0m\r\n`);
        onExitRef.current?.(event.code);
      }
    })
      .then((unsubscribe) => {
        if (disposed) void unsubscribe();
        else detach = unsubscribe;
      })
      .catch((error: unknown) => {
        term.write(`\x1b[31m${String(error)}\x1b[0m\r\n`);
      });

    const report = () => void resizeSession(sessionId, term.cols, term.rows).catch(() => {});
    report();
    const dataSub = term.onData((data) => void writeInput(sessionId, data).catch(() => {}));
    // Solo teclas: las respuestas de xterm a consultas de la shell también pasan por `onData`.
    const keySub = term.onKey(() => {
      keySub.dispose();
      onUserInputRef.current?.();
    });
    const resizeSub = term.onResize(report);
    // Título que pone el programa (p. ej. `claude --name …`): lo usa la pestaña si no se renombró.
    const titleSub = term.onTitleChange((title) =>
      useSessionsStore.getState().setProgramTitle(sessionId, title),
    );
    // Alinea la terminal a píxeles físicos enteros: corrida medio píxel se ve borrosa (pixel-snap.ts).
    let shift = { x: 0, y: 0 };
    let frame = 0;
    const snap = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = term.element;
        if (!el?.offsetWidth) return;
        const rect = el.getBoundingClientRect();
        const scale = rect.width / el.offsetWidth;
        const dpr = window.devicePixelRatio || 1;
        // Posición sin el ajuste anterior (que también está escalado).
        const left = rect.left - shift.x * scale;
        const top = rect.top - shift.y * scale;
        shift = { x: snapOffset(left, dpr, scale), y: snapOffset(top, dpr, scale) };
        el.style.translate = `${shift.x}px ${shift.y}px`;
      });
    };
    const observer = new ResizeObserver(() => {
      fitNow();
      snap();
    });
    observer.observe(container);
    // También cambia al pasar la ventana a otra pantalla (otra escala).
    window.addEventListener("resize", snap);
    const stopMove = onMoveRef.current?.(snap);
    const cleanupExtras = onReadyRef.current?.(term);
    termRef.current = term;
    if (activeRef.current) term.focus();

    return () => {
      disposed = true;
      termRef.current = null;
      cancelAnimationFrame(frame);
      stopMove?.();
      window.removeEventListener("resize", snap);
      cleanupExtras?.();
      observer.disconnect();
      dataSub.dispose();
      keySub.dispose();
      resizeSub.dispose();
      titleSub.dispose();
      void detach?.();
      term.dispose();
    };
  }, [sessionId]);

  // WebGL solo mientras se ve. Si el contexto se pierde, sigue con el renderer DOM.
  // biome-ignore lint/correctness/useExhaustiveDependencies: otra `sessionId` es otra terminal.
  useEffect(() => {
    const term = termRef.current;
    if (!term || !gpu) return;
    let webgl: WebglAddon | null = null;
    try {
      const addon = new WebglAddon();
      addon.onContextLoss(() => {
        addon.dispose();
        webgl = null;
      });
      term.loadAddon(addon);
      webgl = addon;
    } catch {
      // Sin WebGL: xterm usa el renderer DOM.
    }
    return () => {
      // Si la terminal ya se destruyó, se llevó el addon con ella.
      if (termRef.current === term) webgl?.dispose();
    };
  }, [gpu, sessionId]);

  // El foco vuelve a la terminal al activarla o cuando se pide.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusSignal` solo dispara el efecto.
  useEffect(() => {
    if (active) termRef.current?.focus();
  }, [active, focusSignal]);

  return <div ref={containerRef} className="h-full w-full" />;
}
