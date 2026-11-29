import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { useSettingsStore } from "@/stores/settings-store";
import { useUpdateStore } from "@/stores/update-store";

/** Primera búsqueda un rato después de abrir, para no competir con el arranque. */
const FIRST_CHECK_MS = 8_000;
/** Para quien deja Lenz abierto días enteros. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Aviso de que hay una versión nueva de Lenz en `lenz-releases`. Busca solo en la app instalada
 * (en desarrollo no hay nada que actualizar) y si "Buscar actualizaciones al abrir" está activo.
 * Al instalar, las terminales siguen vivas en el daemon (ADR 0008).
 */
export function AppUpdateNotice() {
  const t = useT().app.appUpdate;
  const enabled = useSettingsStore((s) => s.loaded && s.settings.checkUpdates);
  const { status, version, progress, dismissed, check, install, dismiss } = useUpdateStore();

  useEffect(() => {
    if (!hasBackend() || import.meta.env.DEV || !enabled) return;
    const first = window.setTimeout(() => void check(), FIRST_CHECK_MS);
    const every = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [enabled, check]);

  if (dismissed || (status !== "available" && status !== "installing") || !version) return null;

  const installing = status === "installing";
  return (
    <div
      role="status"
      className="absolute inset-x-0 top-11 z-40 flex flex-wrap items-center justify-center gap-3 bg-navy-800/90 px-4 py-2 text-xs"
    >
      <span>
        {installing
          ? t.installing(progress === null ? null : Math.round(progress * 100))
          : t.available(version)}
      </span>
      {!installing && (
        <>
          <Button variant="ghost" onClick={() => void install()}>
            {t.install}
          </Button>
          <Button variant="ghost" onClick={dismiss}>
            {t.later}
          </Button>
        </>
      )}
    </div>
  );
}
