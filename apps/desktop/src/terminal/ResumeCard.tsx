import { ProviderLogo } from "@/canvas/ProviderLogo";
import { useT } from "@/i18n/i18n";

/**
 * Tarjeta sobre una pestaña de Claude que ya no corre (el proceso terminó, o es de antes de
 * reiniciar el daemon): reanudar la conversación donde quedó, o cerrar la pestaña.
 */
export function ResumeCard({
  dormant,
  onResume,
  onClose,
}: {
  /** De antes de reiniciar el daemon: no hay pantalla de fondo, solo la tarjeta. */
  dormant: boolean;
  onResume: () => void;
  onClose: () => void;
}) {
  const t = useT().terminal.resume;
  return (
    <div
      className={`absolute inset-0 z-10 flex items-center justify-center p-6 ${dormant ? "" : "bg-navy-950/70"}`}
    >
      <section
        aria-label={dormant ? t.dormantTitle : t.title}
        className="flex w-full max-w-[400px] flex-col gap-3 rounded-2xl border border-navy-800 bg-navy-900 p-5 shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 flex-none place-items-center rounded-lg bg-navy-950">
            <ProviderLogo provider="claude" size={18} />
          </span>
          <h2 className="m-0 font-semibold text-[14px] text-ice leading-snug">
            {dormant ? t.dormantTitle : t.title}
          </h2>
        </div>
        <p className="m-0 text-[12.5px] text-ice/65 leading-relaxed">{t.body}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onResume}
            className="h-8 flex-1 cursor-pointer rounded-lg border-0 bg-electric-600 px-3 font-medium text-[12.5px] text-white hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2"
          >
            {t.resume}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 cursor-pointer rounded-lg border border-navy-800 bg-transparent px-3 text-[12.5px] text-ice hover:bg-ice/[0.06] focus-visible:outline-2 focus-visible:outline-electric-400"
          >
            {t.close}
          </button>
        </div>
      </section>
    </div>
  );
}
