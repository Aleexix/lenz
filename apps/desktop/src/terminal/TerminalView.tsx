import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import { t } from "@/i18n/i18n";
import { attachSession, resizeSession, writeInput } from "@/lib/ipc";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { snapOffset } from "./pixel-snap";
import { fixScaledMouse, setTerminalScale } from "./render-scale";
import { terminalTheme } from "./theme";
import { WriteQueue } from "./write-queue";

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
  /**
   * Pestaña dormida: solo muestra la pantalla guardada. No le manda teclas ni tamaño al daemon
   * (no hay proceso que los reciba).
   */
  frozen?: boolean;
  /**
   * Por cuánto se multiplica la letra (el zoom del lienzo, cuyo nodo deshace la escala): así se
   * dibuja nítida. Al cambiar no se reajustan columnas ni filas. Ver `render-scale.ts`.
   */
  renderScale?: number;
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
  frozen = false,
  renderScale = 1,
}: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const queueRef = useRef<WriteQueue | null>(null);
  /** Se ve: la que no (pestaña oculta) escribe poco y cada tanto. */
  const visibleRef = useRef(gpu);
  visibleRef.current = gpu;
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
  const scaleRef = useRef(renderScale);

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
      // Las marcas de los resultados de búsqueda (`@xterm/addon-search`) usan decoraciones.
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    setTerminalScale(term, scaleRef.current);
    term.open(container);
    fixScaledMouse(term);
    // Mientras se reproduce un snapshot la terminal tiene el tamaño del PTY: no se ajusta ni se
    // informa hasta que termine.
    let replaying = false;
    /** Ya se reprodujo el primer snapshot: desde ahí se le informa el tamaño al PTY. */
    let synced = false;
    // Oculta (`display: none`) mide 0: no se ajusta hasta que vuelva a verse.
    // Si lo que cambió es la escala (zoom del lienzo), se conservan columnas y filas: la letra y
    // el contenedor crecieron juntos, y reajustar movería el PTY por un redondeo.
    let fittedScale = scaleRef.current;
    const fitNow = () => {
      if (replaying) return;
      if (fittedScale !== scaleRef.current) {
        fittedScale = scaleRef.current;
        return;
      }
      if (container.clientWidth > 0 && container.clientHeight > 0) fit.fit();
    };
    fitNow();

    let disposed = false;
    let detach: (() => Promise<void>) | null = null;

    // Lo que llega va por la cola (control de flujo, `write-queue.ts`): en orden, por bloques y
    // con poco presupuesto mientras la terminal no se ve.
    const queue = new WriteQueue(term);
    queueRef.current = queue;
    queue.setVisible(visibleRef.current && !document.hidden);
    attachSession(sessionId, (event) => {
      if (event.kind === "snapshot") {
        // La pantalla completa reemplaza lo pendiente. El reinicio (`ESC c`) va en la cola, en su
        // turno: `term.reset()` cortaría una escritura que xterm todavía está procesando.
        // Se reproduce al tamaño del PTY, el que tenía al generarse: con menos filas, las de más
        // del repintado de ConPTY se irían al historial como líneas vacías. Al achicar después,
        // xterm descarta primero las filas vacías de abajo del cursor. Luego se ajusta al panel
        // (y eso le informa el tamaño al PTY).
        const { cols, rows } = event;
        queue.clear();
        queue.push("\x1bc");
        queue.run(() => {
          if (cols < 2 || rows < 2) return;
          replaying = true;
          term.resize(cols, rows);
        });
        queue.push(event.data);
        queue.run(() => {
          replaying = false;
          synced = true;
          const before = { cols: term.cols, rows: term.rows };
          fitNow();
          // Si el ajuste cambió el tamaño, `onResize` ya lo informó. Si no, se informa solo si el
          // PTY quedó con otro tamaño (p. ej. no se pudo reproducir al suyo).
          const same = term.cols === before.cols && term.rows === before.rows;
          if (same && (term.cols !== cols || term.rows !== rows)) report();
        });
      } else if (event.kind === "output") {
        queue.push(event.data);
      } else {
        queue.push(`\r\n\x1b[2m${t().terminal.processExited(event.code)}\x1b[0m\r\n`);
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

    // No se informa nada hasta reproducir el primer snapshot: `attachSession` y `resizeSession`
    // son comandos independientes, y si el Resize le ganara al Subscribe el snapshot saldría al
    // tamaño nuevo con el scrollback pintado al viejo (vuelven las líneas vacías al historial).
    const report = () => {
      if (synced && !replaying && !frozen) {
        void resizeSession(sessionId, term.cols, term.rows).catch(() => {});
      }
    };
    const dataSub = term.onData((data) => {
      if (!frozen) void writeInput(sessionId, data).catch(() => {});
    });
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
    // Con la ventana minimizada o tapada, ninguna terminal se ve.
    const onVisibility = () => queue.setVisible(visibleRef.current && !document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      queue.dispose();
      queueRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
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
  }, [sessionId, frozen]);

  // Zoom del lienzo: la letra a escala (con las mismas columnas y filas).
  useEffect(() => {
    scaleRef.current = renderScale;
    const term = termRef.current;
    if (!term) return;
    setTerminalScale(term, renderScale);
    const base = useSettingsStore.getState().settings.terminalFontSize;
    const size = base * renderScale;
    if (term.options.fontSize !== size) term.options.fontSize = size;
    if (renderScale === 1) return;
    // Con la letra escalada, las celdas redondean a píxeles y las mismas columnas pueden quedar
    // un poco más anchas que el panel: la última se cortaría. Se achica la letra lo justo.
    let frame = 0;
    const shrink = (tries: number) => {
      const screen = term.element?.querySelector<HTMLElement>(".xterm-screen");
      const box = containerRef.current;
      if (!screen || !box || box.clientWidth === 0) return;
      const ratio = Math.min(
        box.clientWidth / screen.offsetWidth,
        box.clientHeight / screen.offsetHeight,
      );
      const current = term.options.fontSize ?? size;
      if (ratio < 1 && tries < 4) {
        term.options.fontSize = Math.floor(current * ratio * 10) / 10;
        frame = requestAnimationFrame(() => shrink(tries + 1));
      }
    };
    frame = requestAnimationFrame(() => shrink(0));
    return () => cancelAnimationFrame(frame);
  }, [renderScale]);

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

  useEffect(() => {
    queueRef.current?.setVisible(gpu && !document.hidden);
  }, [gpu]);

  // El foco vuelve a la terminal al activarla o cuando se pide.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusSignal` solo dispara el efecto.
  useEffect(() => {
    if (active) termRef.current?.focus();
  }, [active, focusSignal]);

  return <div ref={containerRef} className="h-full w-full" />;
}
