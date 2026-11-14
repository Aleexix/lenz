import { useLayoutEffect, useRef } from "react";
import { useWindowActive } from "@/lib/use-window-active";
import AsciiOcean, { type AsciiOceanProps } from "@/vendor/ascii-ocean/AsciiOcean.js";
import { useOceanTheme } from "./ocean-theme";

/** Valores por defecto de los controles del componente en Framer: se usa tal cual. */
const FRAMER_DEFAULTS: AsciiOceanProps = {
  sharkType: "classic",
  sharkCount: 4,
  sharkSize: 1,
  fishCount: 180,
  fishType: "mixed",
  speed: 1,
  autoCell: true,
  cellSize: 11,
  background: "#000000",
  showGrid: true,
  gridColor: "#ffffff",
  fishColor: "#e6eeff",
  wakeColor: "#6ee6ff",
  customSharkColor: false,
  sharkColor: "#78a0dc",
  accentColors: ["#e0892c", "#e03a32", "#b44ae0", "#33c8cc", "#3cb54a", "#3150e8", "#d9c14a"],
  sharkChars: ":;t%SX8#@",
  fishChar: "-",
  interactive: true,
};

/**
 * Fondo de la pantalla de inicio: el océano ASCII de Framer, sin modificar, con los
 * colores de la app (variables `--ocean-*` de styles.css) en lugar del negro original.
 *
 * Sin foco o minimizada, la ventana muestra el último cuadro congelado y el océano se
 * pausa: con `display: none` el componente deja de verse (su IntersectionObserver) y
 * detiene su bucle. Medido con la ventana minimizada, animando gastaba ~1 núcleo.
 */
export function OceanBackground() {
  const theme = useOceanTheme();
  const active = useWindowActive();
  const liveRef = useRef<HTMLDivElement>(null);
  const stillRef = useRef<HTMLCanvasElement>(null);

  // Al perder el foco, copia el cuadro actual antes de que se pinte la pausa.
  useLayoutEffect(() => {
    if (active) return;
    const live = liveRef.current?.querySelector("canvas");
    const still = stillRef.current;
    if (!live || !still || live.width === 0) return;
    still.width = live.width;
    still.height = live.height;
    still.getContext("2d")?.drawImage(live, 0, 0);
  }, [active]);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={stillRef}
        aria-hidden
        className={`absolute inset-0 h-full w-full ${active ? "hidden" : "block"}`}
      />
      <div ref={liveRef} className={`h-full w-full ${active ? "block" : "hidden"}`}>
        <AsciiOcean
          {...FRAMER_DEFAULTS}
          // Lenz viene del tiburón martillo: todos los tiburones del inicio son martillo.
          sharkType="hammerhead"
          background={theme.background}
          gridColor={theme.grid}
          fishColor={theme.fish}
          wakeColor={theme.wake}
          customSharkColor
          sharkColor={theme.shark}
          accentColors={theme.accents}
        />
      </div>
    </div>
  );
}
