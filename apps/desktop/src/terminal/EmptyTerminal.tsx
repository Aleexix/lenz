import { SquareTerminal } from "lucide-react";
import type { ReactNode } from "react";
import { launchSpec } from "@/agents/profiles";
import { useInstalledAgents } from "@/agents/use-installed-agents";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { BrandMark } from "@/components/ui/BrandMark";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec } from "@/lib/ipc";
import { useShortcutLabel } from "@/lib/use-shortcuts";

/**
 * El proyecto no tiene terminales (se cerraron todas, o no se pudo abrir la primera): accesos para
 * abrir una shell o uno de los agentes instalados.
 */
export function EmptyTerminal({
  project,
  failed,
  onOpen,
}: {
  /** Nombre del proyecto a la vista, o `null` si no hay ninguno. */
  project: string | null;
  /** La primera terminal no se pudo abrir: se avisa arriba de los accesos. */
  failed: boolean;
  onOpen: (launch?: LaunchSpec, provider?: string) => void;
}) {
  const t = useT().terminal;
  const newKeys = useShortcutLabel("terminalNew");
  const agents = useInstalledAgents(true);
  const backend = hasBackend();

  return (
    <div className="absolute inset-0 flex overflow-auto p-8">
      {/* `m-auto` centra y, si no cabe, deja desplazarse sin cortar arriba. */}
      <div className="m-auto flex flex-col items-center gap-2 text-center">
        <BrandMark className="mb-3 w-14 text-ice opacity-30" />
        <h2 className="m-0 font-semibold text-[20px] text-ice tracking-[-0.02em]">
          {t.empty.title}
        </h2>
        {failed && <p className="m-0 font-mono text-[12px] text-err">{t.openFailed}</p>}
        <p className="m-0 mb-5 text-[14px] text-ice/60">
          {backend ? t.empty.body(project) : t.desktopOnly}
        </p>
        {backend && (
          <div className="flex max-w-[600px] flex-wrap justify-center gap-2">
            {agents.map((agent) => (
              <OpenCard
                key={agent.id}
                icon={<ProviderLogo provider={agent.provider} size={19} />}
                label={agent.name}
                detail={<span className="font-mono text-[11px] text-ice/60">{agent.command}</span>}
                onClick={() => onOpen(launchSpec(agent), agent.provider)}
              />
            ))}
            <OpenCard
              icon={<SquareTerminal aria-hidden="true" className="size-[19px] text-ice" />}
              label={t.newTerminal}
              detail={
                <kbd className="rounded bg-navy-800 px-1.5 py-px font-mono text-[11px] text-ice/80">
                  {newKeys}
                </kbd>
              }
              onClick={() => onOpen()}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function OpenCard({
  icon,
  label,
  detail,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  detail: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-[136px] cursor-pointer flex-col items-center gap-2 rounded-xl border border-navy-800 bg-navy-900 px-3 py-4 text-[13px] text-ice transition-[background-color,border-color,scale] duration-150 ease-out hover:border-ice/20 hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] motion-reduce:transition-none"
    >
      <span className="grid size-9 place-items-center rounded-lg bg-navy-800">{icon}</span>
      <span className="font-medium">{label}</span>
      {detail}
    </button>
  );
}
