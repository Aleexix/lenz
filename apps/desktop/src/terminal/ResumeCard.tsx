import { CornerDownLeft, Moon, Play, SquareTerminal } from "lucide-react";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { useT } from "@/i18n/i18n";

/**
 * Terminal que ya no corre: una de Claude cuyo proceso terminó, o cualquiera de antes de
 * reiniciar el daemon. La pantalla queda congelada y atenuada, y abajo, donde iría el prompt, una
 * barra para reanudar la conversación de Claude o reabrir la terminal en la misma carpeta. Enter
 * también lo hace (lo maneja `TerminalScreen`).
 */
export function ResumeCard({
  dormant,
  claude = true,
  onResume,
}: {
  /** De antes de reiniciar el daemon: la pantalla de fondo es la última que se guardó. */
  dormant: boolean;
  /** Tiene una conversación de Claude que se retoma; si no, se reabre la terminal. */
  claude?: boolean;
  onResume: () => void;
}) {
  const t = useT().terminal.resume;
  const title = claude ? (dormant ? t.dormantTitle : t.title) : t.shellTitle;
  const body = claude ? t.body : t.shellBody;
  const action = claude ? t.resume : t.reopen;
  return (
    <div
      // Siempre hay pantalla detrás (la de una dormida la guarda el daemon): se atenúa hacia abajo.
      className="absolute inset-0 z-10 flex flex-col justify-end bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--color-navy-950)_40%,transparent),color-mix(in_oklab,var(--color-navy-950)_88%,transparent)_75%)]"
    >
      <section
        aria-label={title}
        className="lenz-rise m-3 flex items-center gap-3 rounded-xl border border-navy-800 bg-navy-900 py-2.5 pr-2.5 pl-3 shadow-card"
      >
        <span className="relative grid size-[34px] flex-none place-items-center rounded-lg bg-navy-800">
          {claude ? (
            <ProviderLogo provider="claude" size={17} />
          ) : (
            <SquareTerminal aria-hidden="true" className="size-[17px] text-ice" strokeWidth={2} />
          )}
          <span className="absolute -right-1.5 -bottom-1.5 grid size-[18px] place-items-center rounded-full bg-navy-900 text-ice/85 shadow-[0_0_0_1px_var(--color-navy-800)]">
            <Moon aria-hidden="true" className="size-2.5" strokeWidth={2.25} />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-body text-ice">{title}</span>
          <span className="truncate text-small text-ice/60">{body}</span>
        </span>
        <button
          type="button"
          onClick={onResume}
          title={t.enter}
          className="flex h-8 flex-none cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-electric-600 pr-1.5 pl-2.5 font-medium text-body text-white transition-[background-color,scale] duration-150 ease-out hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.96] motion-reduce:transition-none"
        >
          <Play aria-hidden="true" className="size-3.5" fill="currentColor" />
          {action}
          <kbd className="grid h-[18px] min-w-[18px] place-items-center rounded bg-white/20 px-1">
            <CornerDownLeft aria-hidden="true" className="size-3" strokeWidth={2.25} />
            <span className="sr-only">Enter</span>
          </kbd>
        </button>
      </section>
    </div>
  );
}
