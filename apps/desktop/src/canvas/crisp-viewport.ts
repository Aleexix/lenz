import type { Viewport } from "@xyflow/react";

/** Cerca de este margen del 100% el zoom se fija en 100%: ahí las terminales se ven nítidas. */
export const SNAP_ZOOM_MARGIN = 0.06;

/**
 * Vista "nítida": el lienzo escala las terminales con CSS, así que un zoom de 0.97 o un
 * desplazamiento de medio píxel las deja borrosas. Fija el zoom en 1 si quedó cerca (sin mover el
 * punto `anchor`, en píxeles de pantalla) y redondea el desplazamiento a píxeles del dispositivo.
 *
 * Solo fija el zoom si se estaba acercando al 100% (desde `fromZoom`, el zoom al empezar): si se
 * aleja de a poco (trackpad, pasos cortos), lo dejaría atrapado en el 100%.
 */
export function crispViewport(
  { x, y, zoom }: Viewport,
  anchor: { x: number; y: number },
  dpr = 1,
  fromZoom = 0,
): Viewport {
  let next = { x, y, zoom };
  const gap = Math.abs(zoom - 1);
  if (zoom !== 1 && gap < SNAP_ZOOM_MARGIN && gap < Math.abs(fromZoom - 1)) {
    const k = 1 / zoom;
    next = { x: anchor.x - (anchor.x - x) * k, y: anchor.y - (anchor.y - y) * k, zoom: 1 };
  }
  const round = (v: number) => Math.round(v * dpr) / dpr;
  return { x: round(next.x), y: round(next.y), zoom: next.zoom };
}
