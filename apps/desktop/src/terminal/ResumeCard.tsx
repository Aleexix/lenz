import { CornerDownLeft, Moon, Play } from "lucide-react";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { useT } from "@/i18n/i18n";

/**
 * Pestaña de Claude que ya no corre (el proceso terminó, o es de antes de reiniciar el daemon): la
 * pantalla queda congelada y atenuada, y abajo, donde iría el prompt, una barra para reanudar la
 * conversación donde quedó. Enter también reanuda (lo maneja `TerminalScreen`).
 */
export function ResumeCard({
  dormant,
  onResume,
}: {
  /** De antes de reiniciar el daemon: no hay pantalla de fondo, solo la barra. */
  dormant: boolean;
  onResume: () => void;
}) {
  const t = useT().terminal.resume;
  const title = dormant ? t.dormantTitle : t.title;
  return (
    <div
      className={`absolute inset-0 z-10 flex flex-col justify-end ${
        dormant
          ? ""
          : "bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--color-navy-950)_40%,transparent),color-mix(in_oklab,var(--color-navy-950)_88%,transparent)_75%)]"
      }`}
    >
      <section
        aria-label={title}
        className="lenz-rise m-3 flex items-center gap-3 rounded-xl border border-navy-800 bg-navy-900 py-2.5 pr-2.5 pl-3 shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
      >
        <span className="relative grid size-[34px] flex-none place-items-center rounded-lg bg-navy-800">
          <ProviderLogo provider="claude" size={17} />
          <span className="absolute -right-1.5 -bottom-1.5 grid size-[18px] place-items-center rounded-full bg-navy-900 text-ice/80 shadow-[0_0_0_1px_var(--color-navy-800)]">
            <Moon aria-hidden="true" className="size-2.5" strokeWidth={2.25} />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-[13px] text-ice">{title}</span>
          <span className="truncate text-[12px] text-ice/60">{t.body}</span>
        </span>
        <button
          type="button"
          onClick={onResume}
          title={t.enter}
          className="flex h-8 flex-none cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-electric-600 pr-1.5 pl-2.5 font-medium text-[12.5px] text-white transition-[background-color,scale] duration-150 ease-out hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.96] motion-reduce:transition-none"
        >
          <Play aria-hidden="true" className="size-3.5" fill="currentColor" />
          {t.resume}
          <kbd className="grid h-[18px] min-w-[18px] place-items-center rounded bg-white/20 px-1">
            <CornerDownLeft aria-hidden="true" className="size-3" strokeWidth={2.25} />
            <span className="sr-only">Enter</span>
          </kbd>
        </button>
      </section>
    </div>
  );
}
