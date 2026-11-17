import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/ui/BrandMark";
import { ArrowRightIcon, SettingsIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { SettingsDialog } from "@/settings/SettingsDialog";
import { OceanBackground } from "./OceanBackground";

type HomeScreenProps = {
  version: string | null;
  /** Se llama al pulsar la flecha para salir del inicio. */
  onEnter: () => void;
};

/** Pantalla de inicio: el océano ASCII de fondo y un recuadro con una flecha para entrar. */
export function HomeScreen({ version, onEnter }: HomeScreenProps) {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsShortcut = useShortcutLabel("openSettings");

  // Mod+, abre Ajustes también desde el inicio, como en la pantalla de trabajo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isShortcut(e, "openSettings")) return;
      e.preventDefault();
      setSettingsOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // El océano escucha `pointerdown` en todo el documento para salpicar. Lo cortamos aquí
  // para quitar el efecto de clic sin tocar el componente (los peces siguen huyendo del cursor).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stop = (e: PointerEvent) => e.stopPropagation();
    root.addEventListener("pointerdown", stop);
    return () => root.removeEventListener("pointerdown", stop);
  }, []);

  return (
    <>
      {/* Fuera del contenedor: ese corta `pointerdown`, y los menús de Ajustes lo necesitan. */}
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <div ref={rootRef} className="relative h-full overflow-hidden bg-(--ocean-background)">
        <div className="absolute inset-0">
          <OceanBackground />
        </div>
        {/* Oscurece el centro con el color de fondo para que el texto se lea sobre el agua. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_46%_52%_at_50%_50%,color-mix(in_srgb,var(--ocean-background)_86%,transparent)_0%,color-mix(in_srgb,var(--ocean-background)_55%,transparent)_55%,transparent_100%)]"
        />

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-6 px-4 text-center">
          <div className="flex flex-col items-center gap-3.5">
            <BrandMark className="w-24 text-ice" />
            <h1 className="m-0 font-semibold text-[clamp(64px,8vw,120px)] text-ice leading-[0.9] tracking-[-0.055em]">
              Lenz
            </h1>
            <p className="m-0 text-ice/70 text-lg">{t.home.tagline}</p>
          </div>

          <button
            type="button"
            onClick={onEnter}
            aria-label={t.home.enter}
            className="group pointer-events-auto flex size-13 items-center justify-center cursor-pointer rounded-[14px] border border-ice/35 bg-navy-900/50 text-ice/90 transition-colors hover:border-electric-400/70 hover:bg-electric-400/10 hover:text-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 motion-reduce:transition-none"
          >
            <ArrowRightIcon className="size-5 stroke-[1.75] transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
          </button>
        </div>

        <div className="absolute bottom-3 left-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t.workspace.views.settings}
            title={`${t.workspace.views.settings} (${settingsShortcut})`}
            className="grid size-9 cursor-pointer place-items-center rounded-[10px] border border-ice/20 bg-navy-900/50 text-ice/70 transition-colors hover:border-electric-400/60 hover:bg-electric-400/10 hover:text-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
          >
            <SettingsIcon className="size-[18px]" />
          </button>
          <p className="pointer-events-none m-0 font-mono text-[11px] text-ice/35">{t.home.hint}</p>
        </div>
        {version && (
          <p className="pointer-events-none absolute right-4.5 bottom-3.5 m-0 font-mono text-[11px] text-ice/35">
            v{version}
          </p>
        )}
      </div>
    </>
  );
}
