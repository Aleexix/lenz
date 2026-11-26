/**
 * Corre `task` cuando el navegador esté libre (o a los `timeout` ms como mucho), para trabajo que
 * no tiene que competir con el primer dibujo: p. ej. descargar por adelantado las vistas pesadas.
 * Devuelve la función que lo cancela.
 */
export function whenIdle(task: () => void, timeout = 2000): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(task, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 200);
  return () => window.clearTimeout(id);
}
