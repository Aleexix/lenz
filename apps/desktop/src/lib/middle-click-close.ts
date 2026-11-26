import type { MouseEvent } from "react";

/**
 * Props para cerrar una pestaña con el clic medio (la rueda del mouse), como en el navegador.
 * `onMouseDown` evita que WebView2 active el desplazamiento automático de la rueda; el cierre va
 * en `onAuxClick`, así solo cierra si se suelta sobre la misma pestaña. `close` debe ser el mismo
 * camino que la ✕ (con su confirmación, si la tiene).
 */
export function middleClickClose(close: () => void) {
  return {
    onMouseDown: (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    },
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
  };
}
