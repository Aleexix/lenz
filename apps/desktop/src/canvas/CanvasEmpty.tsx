import { PlusIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";

type CanvasEmptyProps = {
  /** Abre el menú rápido en ese punto de la pantalla (como el doble clic en el fondo). */
  onMenu: (clientX: number, clientY: number) => void;
};

/**
 * Lienzo vacío: un solo botón "+" que abre el menú rápido justo debajo. Minimalista y quieto;
 * el fondo sigue siendo el lienzo, así que el doble clic también funciona.
 */
export function CanvasEmpty({ onMenu }: CanvasEmptyProps) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center pb-16">
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          aria-label={t.canvas.empty.firstNode}
          className="pointer-events-auto grid size-11 place-items-center rounded-full border border-navy-800 bg-navy-900 text-ice/60 hover:border-electric-400 hover:text-electric-400 focus-visible:border-electric-400 focus-visible:outline-none"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(r.left + r.width / 2, r.bottom + 8);
          }}
        >
          <PlusIcon className="size-[18px]" />
        </button>
        <span className="text-[12px] text-ice/40">{t.canvas.empty.firstNode}</span>
      </div>
    </div>
  );
}
