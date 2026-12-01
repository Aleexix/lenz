import type { Terminal } from "@xterm/xterm";

/**
 * Terminales del lienzo con el lienzo acercado o alejado.
 *
 * El lienzo escala sus nodos con CSS (`transform: scale`). Una terminal escalada así se ve
 * borrosa (xterm dibuja a su tamaño y el navegador estira los píxeles) y además el mouse cae en
 * otro lugar: xterm calcula la fila y la columna con la distancia en pantalla, ya escalada.
 *
 * - **Nitidez:** con el lienzo quieto, el nodo deshace la escala (`scale(1 / zoom)`) y la terminal
 *   dibuja con la letra multiplicada por el zoom (`renderScale`): queda a escala real en
 *   pantalla, con las mismas columnas y filas (el PTY no cambia de tamaño).
 * - **Mouse:** mientras tanto (en medio de un zoom) la escala no es 1; [`fixScaledMouse`] corrige
 *   la posición antes de que xterm la convierta en fila y columna.
 */

const scales = new WeakMap<Terminal, number>();

/** Por cuánto se multiplica la letra de esta terminal (1 fuera del lienzo). */
export const terminalScale = (term: Terminal) => scales.get(term) ?? 1;

export const setTerminalScale = (term: Terminal, scale: number) => {
  scales.set(term, scale);
};

type Coords = unknown;
type MouseService = {
  getCoords: (event: MouseEvent, element: HTMLElement, ...rest: unknown[]) => Coords;
  getMouseReportCoords: (event: MouseEvent, element: HTMLElement) => Coords;
};

/** La posición del evento como si `element` no estuviera escalado (xterm solo lee `clientX/Y`). */
function unscaled(event: MouseEvent, element: HTMLElement): MouseEvent {
  const rect = element.getBoundingClientRect();
  const sx = element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
  const sy = element.offsetHeight > 0 ? rect.height / element.offsetHeight : sx;
  if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) return event;
  return {
    clientX: rect.left + (event.clientX - rect.left) / sx,
    clientY: rect.top + (event.clientY - rect.top) / sy,
  } as MouseEvent;
}

/**
 * Corrige el mouse de xterm dentro de un elemento escalado (selección, clics, reporte de mouse a
 * los programas). Usa la API interna de xterm 5 (`_core._mouseService`): si cambia, no hace nada.
 */
export function fixScaledMouse(term: Terminal): void {
  const core = (term as unknown as { _core?: { _mouseService?: Partial<MouseService> } })._core;
  const service = core?._mouseService;
  if (!service?.getCoords || !service.getMouseReportCoords) return;
  const getCoords = service.getCoords.bind(service);
  const getReport = service.getMouseReportCoords.bind(service);
  service.getCoords = (event, element, ...rest) =>
    getCoords(unscaled(event, element), element, ...rest);
  service.getMouseReportCoords = (event, element) => getReport(unscaled(event, element), element);
}
