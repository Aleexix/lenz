/**
 * Cuánto mover (en px CSS, antes de la escala `scale`) algo que está en `position` px CSS de la
 * pantalla para que caiga en un píxel físico entero.
 *
 * La terminal es una imagen ya dibujada en píxeles físicos: si queda corrida medio píxel físico,
 * el navegador la reinterpola y las letras se ven suaves. Con escala de Windows al 150%, 1 px
 * CSS = 1,5 px físicos, así que basta un borde de 1 px o un nodo en x = 101 para correrla.
 */
export function snapOffset(position: number, dpr: number, scale = 1): number {
  const device = position * dpr;
  return (Math.round(device) - device) / dpr / scale;
}
