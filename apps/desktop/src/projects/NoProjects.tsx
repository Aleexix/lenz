import { Boxes, FolderPlus, Infinity as InfinityIcon, SquareTerminal } from "lucide-react";
import { useT } from "@/i18n/i18n";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import { useExplorerStore } from "@/stores/explorer-store";
import { AgentField } from "./AgentField";

const FEATURE_ICONS = [SquareTerminal, InfinityIcon, Boxes];

type NoProjectsProps = {
  /** Seguir sin proyecto: la vista Terminal abre una terminal en la carpeta de siempre. */
  onSkip: () => void;
};

/**
 * Bienvenida cuando todavía no hay ningún proyecto: invita a abrir una carpeta, con Claude Code y
 * los demás agentes repartidos por toda la pantalla; el mouse los va encendiendo como una linterna.
 */
export function NoProjects({ onSkip }: NoProjectsProps) {
  const t = useT().projects.welcome;
  const terminalKeys = useShortcutLabel("terminalNew");
  const open = () => void useExplorerStore.getState().chooseRoot();

  return (
    <section
      aria-labelledby="lenz-welcome-title"
      className="relative flex h-full items-start justify-center overflow-x-hidden overflow-y-auto px-6 py-10 [scrollbar-width:thin]"
    >
      <AgentField />

      <div className="relative z-10 my-auto flex max-w-[560px] flex-col items-center text-center">
        <p className="m-0 mb-4 font-medium font-mono text-caption text-ice/60 uppercase tracking-[0.18em]">
          {t.eyebrow}
        </p>

        <h1
          id="lenz-welcome-title"
          className="m-0 text-balance font-semibold text-[44px] leading-[1.04] tracking-[-0.045em]"
        >
          {t.title}
          <span className="block text-ice/60">{t.subtitle}</span>
        </h1>

        <p className="m-0 mt-5 max-w-[440px] text-pretty text-ice/70 text-ui leading-relaxed">
          {t.body}
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={open}
            className="flex h-11 cursor-pointer items-center gap-2.5 rounded-xl border-0 bg-electric-600 px-5 font-semibold text-ui text-white shadow-raised transition-[background-color,scale] duration-150 ease-out hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.97] motion-reduce:transition-none"
          >
            <FolderPlus aria-hidden="true" className="size-[18px]" />
            {t.open}
          </button>
          <button
            type="button"
            onClick={onSkip}
            title={terminalKeys}
            className="flex h-11 cursor-pointer items-center rounded-xl border border-navy-800 bg-transparent px-4 font-medium text-body text-ice/70 transition-[background-color,color,scale] duration-150 ease-out hover:bg-navy-900 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.97] motion-reduce:transition-none"
          >
            {t.skip}
          </button>
        </div>

        <ul className="m-0 mt-10 flex list-none flex-wrap justify-center gap-x-6 gap-y-2 p-0">
          {t.features.map((feature, i) => {
            const Icon = FEATURE_ICONS[i] ?? SquareTerminal;
            return (
              <li key={feature} className="flex items-center gap-2 text-caption text-ice/60">
                <Icon aria-hidden="true" className="size-3.5" />
                {feature}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
