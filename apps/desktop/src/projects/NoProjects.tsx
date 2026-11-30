import { FolderPlus } from "lucide-react";
import { useT } from "@/i18n/i18n";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import { useExplorerStore } from "@/stores/explorer-store";
import { ModelCarousel } from "./ModelCarousel";

type NoProjectsProps = {
  /** Seguir sin proyecto: la vista Terminal abre una terminal en la carpeta de siempre. */
  onSkip: () => void;
};

/**
 * Bienvenida cuando todavía no hay ningún proyecto: el logo de Lenz junto a los agentes que se van
 * turnando (Claude Code, Codex, Antigravity…), y la invitación a abrir una carpeta.
 */
export function NoProjects({ onSkip }: NoProjectsProps) {
  const t = useT().projects.welcome;
  const terminalKeys = useShortcutLabel("terminalNew");
  const open = () => void useExplorerStore.getState().chooseRoot();

  return (
    <section
      aria-labelledby="lenz-welcome-title"
      className="flex h-full items-start justify-center overflow-y-auto px-6 py-10 [scrollbar-width:thin]"
    >
      <div className="my-auto flex max-w-[480px] flex-col items-center text-center">
        <ModelCarousel />

        <h1
          id="lenz-welcome-title"
          className="m-0 mt-8 text-balance font-medium text-[40px] leading-[1.05] tracking-[-0.04em]"
        >
          {t.title}
        </h1>
        <p className="m-0 mt-3.5 max-w-[420px] text-pretty text-ice/60 text-ui leading-relaxed">
          {t.body}
        </p>

        <button
          type="button"
          onClick={open}
          className="mt-7 flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-ice px-[18px] font-medium text-body text-navy-975 transition-[opacity,scale] duration-150 ease-out hover:opacity-90 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.97] motion-reduce:transition-none"
        >
          <FolderPlus aria-hidden="true" className="size-4" />
          {t.open}
        </button>
        <button
          type="button"
          onClick={onSkip}
          title={terminalKeys}
          className="mt-2.5 cursor-pointer rounded-md border-0 bg-transparent px-2 py-1.5 text-ice/60 text-small transition-colors duration-150 ease-out hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
        >
          {t.skip}
        </button>
      </div>
    </section>
  );
}
