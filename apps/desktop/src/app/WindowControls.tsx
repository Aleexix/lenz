import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/i18n";
import { appWindow, hasBackend } from "@/lib/ipc";
import { isMac } from "@/lib/platform";

/**
 * Minimizar, pantalla completa y cerrar, para Windows (la ventana no tiene barra nativa).
 * Como los de Windows 11: planos, del alto de la barra y pegados a la esquina, sin cápsula.
 * En macOS no se dibujan: ahí quedan los semáforos nativos.
 *
 * El botón del medio entra y sale de la pantalla completa, igual que F11 (la app arranca en ella).
 */
export function WindowControls() {
  const t = useT();
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!hasBackend() || isMac) return;
    let active = true;
    const refresh = () =>
      void appWindow
        .isFullscreen()
        .then((full) => active && setFullscreen(full))
        .catch(() => {});
    refresh();
    const unlisten = appWindow.onResized(refresh);
    return () => {
      active = false;
      void unlisten.then((fn) => fn());
    };
  }, []);

  if (!hasBackend() || isMac) return null;

  return (
    <div className="flex h-full flex-none items-stretch">
      <ControlButton label={t.window.minimize} onClick={() => void appWindow.minimize()}>
        <path d="M0.5 5.5h10" />
      </ControlButton>
      <ControlButton
        label={fullscreen ? t.window.exitFullscreen : t.window.fullscreen}
        onClick={() => void appWindow.toggleFullscreen().catch(() => {})}
      >
        {fullscreen ? (
          <>
            <rect x="0.5" y="2.5" width="8" height="8" rx="1" />
            <path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-1" />
          </>
        ) : (
          <rect x="0.5" y="0.5" width="10" height="10" rx="1" />
        )}
      </ControlButton>
      <ControlButton
        label={t.window.close}
        title={t.window.closeTitle}
        onClick={() => void appWindow.close()}
        danger
      >
        <path d="M0.5 0.5l10 10M10.5 0.5l-10 10" />
      </ControlButton>
    </div>
  );
}

type ControlButtonProps = {
  label: string;
  title?: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
};

function ControlButton({ label, title, onClick, danger = false, children }: ControlButtonProps) {
  // Cerrar se pone rojo como en Windows (#c42b1c); los otros, un velo del color del texto.
  const hover = danger
    ? "hover:bg-[#c42b1c] hover:text-white active:bg-[#c42b1c]/80"
    : "hover:bg-ice/[0.08] hover:text-ice active:bg-ice/[0.05]";
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      className={`grid w-[46px] cursor-default place-items-center border-0 bg-transparent text-ice/70 transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${hover}`}
    >
      <svg
        width="11"
        height="11"
        viewBox="0 0 11 11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        aria-hidden="true"
        shapeRendering="geometricPrecision"
      >
        {children}
      </svg>
    </button>
  );
}
