import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { daemonUpdatePending, hasBackend, restartDaemon } from "@/lib/ipc";
import { useSessionsStore } from "@/stores/sessions-store";

/** Cada cuánto se vuelve a preguntar (la app puede reconectarse a otro daemon por su cuenta). */
const CHECK_MS = 60_000;

/**
 * Aviso de que corre un daemon de otra versión porque tenía terminales abiertas (reiniciarlo las
 * habría cerrado, ver ADR 0008). La versión nueva se aplica sola la próxima vez que Lenz arranque
 * sin terminales abiertas, o ya con "Aplicar ahora": las terminales vuelven dormidas, en su lugar,
 * con su última pantalla, para reabrirlas.
 */
export function DaemonUpdateNotice() {
  const t = useT().app.daemonUpdate;
  const loadSessions = useSessionsStore((s) => s.load);
  const ready = useSessionsStore((s) => s.status === "ready");
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasBackend() || !ready) return;
    const check = () =>
      void daemonUpdatePending()
        .then(setPending)
        .catch(() => setPending(false));
    check();
    const id = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(id);
  }, [ready]);

  if (!pending) return null;

  const apply = async () => {
    setBusy(true);
    try {
      await restartDaemon();
      setPending(false);
    } catch (error) {
      console.warn("restart_daemon", error);
    } finally {
      setBusy(false);
      setConfirming(false);
      await loadSessions();
    }
  };

  return (
    <div
      role="status"
      className="absolute inset-x-0 top-11 z-40 flex flex-wrap items-center justify-center gap-3 bg-navy-800/90 px-4 py-2 text-xs"
    >
      <span>{confirming ? t.confirm : t.pending}</span>
      {confirming ? (
        <>
          <Button variant="ghost" disabled={busy} onClick={() => void apply()}>
            {t.applyNow}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            {t.later}
          </Button>
        </>
      ) : (
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          {t.apply}
        </Button>
      )}
    </div>
  );
}
