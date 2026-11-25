import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useMemo } from "react";
import { appWindow, hasBackend } from "@/lib/ipc";

const CONTROLS = "button, a, input, select, textarea, fieldset, [role='button']";

/** `true` si el evento cae en un control de la barra (esos no mueven la ventana). */
const onControl = (e: ReactMouseEvent<HTMLElement>) =>
  (e.target as HTMLElement).closest(CONTROLS) !== null;

/** Píxeles que hay que mover el mouse con el botón apretado para que cuente como arrastre. */
const DRAG_THRESHOLD = 4;

/**
 * Arrastrar la ventana desde las zonas vacías de la barra superior, sin `data-tauri-drag-region`.
 * Ese atributo le pide a Windows que mueva la ventana apenas se aprieta el botón, y en pantalla
 * completa eso recoloca el cursor aunque no se mueva el mouse. Aquí un clic suelto no hace nada:
 * el arrastre empieza solo después de mover el mouse unos píxeles, y si la ventana está en
 * pantalla completa primero sale de ella. Doble clic maximiza o restaura, como en una barra de
 * título normal. Los botones y controles de la barra quedan fuera.
 */
export function useWindowDrag() {
  return useMemo(() => {
    const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
      if (!hasBackend() || e.button !== 0 || e.detail > 1 || onControl(e)) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const stop = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", stop);
        window.removeEventListener("pointercancel", stop);
      };
      const onMove = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        stop();
        void (async () => {
          if (await appWindow.isFullscreen()) await appWindow.setFullscreen(false);
          await appWindow.startDragging();
        })().catch(() => {});
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);
    };
    const onDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
      if (!hasBackend() || onControl(e)) return;
      void (async () => {
        if (await appWindow.isFullscreen()) await appWindow.setFullscreen(false);
        else await appWindow.toggleMaximize();
      })().catch(() => {});
    };
    return { onPointerDown, onDoubleClick };
  }, []);
}
