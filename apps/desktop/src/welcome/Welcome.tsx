import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";
import { BootIntro } from "./BootIntro";
import type { AgentFound } from "./boot-log";
import { WelcomeSetup } from "./WelcomeSetup";

/** Si el daemon tarda en decir qué agentes hay, la animación arranca igual. */
const DETECT_TIMEOUT_MS = 2500;
/** Agentes que caben en el log. */
const MAX_AGENTS = 4;

const commandName = (command: string) => command.trim().split(/[\\/]/).pop() ?? command;

/** Busca en el equipo los comandos de los perfiles de agentes (Ajustes › Proveedores). */
function useDetectedAgents(): AgentFound[] | null {
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const commands = useMemo(
    () => [...new Set(profiles.map((p) => p.command.trim()).filter(Boolean))].slice(0, MAX_AGENTS),
    [profiles],
  );
  const [found, setFound] = useState<AgentFound[] | null>(null);

  useEffect(() => {
    let live = true;
    const timeout = new Promise((resolve) => setTimeout(resolve, DETECT_TIMEOUT_MS));
    void Promise.race([useCommandsStore.getState().check(commands), timeout]).then(() => {
      if (!live) return;
      const { paths } = useCommandsStore.getState();
      setFound(commands.map((c) => ({ command: commandName(c), installed: Boolean(paths[c]) })));
    });
    return () => {
      live = false;
    };
  }, [commands]);

  return found;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bienvenida de la primera vez que se abre Lenz: la animación de arranque y la
 * configuración en 3 pasos. Es un `<dialog>` modal para quedar encima de todo, también de Ajustes.
 * Esc o «Saltar» se saltan la animación; la configuración se termina con «Empezar».
 */
export function Welcome({ onDone }: { onDone: () => void }) {
  const t = useT().welcome;
  const ref = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<"intro" | "setup">("intro");
  const [reduced] = useState(reducedMotion);
  const agents = useDetectedAgents();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={t.dialog}
      onCancel={(e) => {
        e.preventDefault();
        setPhase("setup");
      }}
      className="m-0 h-full max-h-none w-full max-w-none border-0 bg-navy-975 p-0 text-ice backdrop:bg-navy-975"
    >
      <div
        key={phase}
        className="flex h-full animate-[lenz-fade-in_0.45s_ease-out] items-center justify-center motion-reduce:animate-none"
      >
        {phase === "intro" ? (
          agents && <BootIntro agents={agents} reduced={reduced} onDone={() => setPhase("setup")} />
        ) : (
          <WelcomeSetup onDone={onDone} />
        )}
      </div>
      {phase === "intro" && (
        <div className="absolute right-6 bottom-6 flex items-center gap-2.5">
          <span className="font-mono text-caption text-ice/45">Esc</span>
          <Button variant="ghost" onClick={() => setPhase("setup")}>
            {t.skip}
          </Button>
        </div>
      )}
    </dialog>
  );
}
