import { useEffect, useRef } from "react";
import { CloseIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { SettingsScreen } from "./SettingsScreen";

type SettingsDialogProps = { open: boolean; onClose: () => void };

/**
 * Ajustes en una ventana flotante en el centro de la pantalla, sobre la vista en la que se
 * estaba (desde la barra lateral, con Mod+, o desde la pantalla de inicio). Los cambios se
 * aplican al instante.
 * `<dialog>` modal: atrapa el foco y se cierra con Esc.
 */
export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={t.settings.title}
      onClose={onClose}
      // Un clic en el fondo oscurecido (fuera del recuadro) también cierra.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
      className="m-auto h-[min(780px,88vh)] w-[min(1100px,92vw)] overflow-hidden rounded-2xl border border-navy-800 bg-navy-950 p-0 text-ice shadow-[0_30px_80px_rgba(0,0,0,0.55)] backdrop:bg-navy-975/70 backdrop:backdrop-blur-[2px] open:starting:scale-[0.98] open:starting:opacity-0 transition-[opacity,scale] duration-150 motion-reduce:transition-none"
    >
      {open && (
        <div className="relative h-full">
          <SettingsScreen />
          <button
            type="button"
            aria-label={t.settings.close}
            title={t.settings.closeTitle}
            onClick={onClose}
            className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-lg border border-transparent bg-transparent text-ice/60 transition-colors hover:border-electric-400/30 hover:bg-navy-900 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
          >
            <CloseIcon className="size-4" />
          </button>
        </div>
      )}
    </dialog>
  );
}
