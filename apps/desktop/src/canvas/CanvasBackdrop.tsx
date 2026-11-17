type CanvasBackdropProps = {
  /** `blob:` de la imagen de fondo. */
  url: string;
  /** Cuánto se oscurece (en %), para que el fondo no compita con los nodos. */
  dim: number;
  /** Desenfoque en px. */
  blur: number;
  /** Versión chica para la vista previa de Ajustes (el desenfoque se escala). */
  compact?: boolean;
};

/**
 * Imagen de fondo del lienzo: cubre todo, centrada, fija en la pantalla (no se mueve con el
 * lienzo) y estática, así el navegador la dibuja una vez y no cuesta nada al mover o hacer zoom.
 */
export function CanvasBackdrop({ url, dim, blur, compact = false }: CanvasBackdropProps) {
  const blurPx = compact ? blur / 4 : blur;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-navy-950">
      {/* Con desenfoque la capa se agranda un poco: así los bordes no quedan borrosos. */}
      <div
        className="absolute bg-center bg-cover bg-no-repeat"
        style={{
          inset: -blurPx * 2,
          backgroundImage: `url("${url}")`,
          filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
        }}
      />
      {dim > 0 && <div className="absolute inset-0 bg-navy-950" style={{ opacity: dim / 100 }} />}
    </div>
  );
}
