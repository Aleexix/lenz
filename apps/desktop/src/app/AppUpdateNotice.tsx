import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { getAppInfo, hasBackend } from "@/lib/ipc";
import { useSettingsStore } from "@/stores/settings-store";
import { useUpdateStore } from "@/stores/update-store";
import { ReleaseNotesList } from "./ReleaseNotesList";
import { notesFor } from "./release-notes";

/** Primera búsqueda un rato después de abrir, para no competir con el arranque. */
const FIRST_CHECK_MS = 8_000;
/** Para quien deja Lenz abierto días enteros. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** El aviso de "se actualizó" se va solo (si no trae novedades que leer). */
const UPDATED_MS = 10_000;

/**
 * Tarjeta abajo a la derecha: hay una versión nueva de Lenz en `lenz-releases` (con el avance de
 * la descarga), o Lenz se acaba de actualizar. Busca solo en la app instalada (en desarrollo no
 * hay nada que actualizar) y si "Buscar actualizaciones al abrir" está activo. Si la ventana no
 * está al frente, `update-store` manda además una notificación del sistema, una vez por versión.
 * Al instalar, las terminales siguen vivas en el daemon (ADR 0008).
 */
export function AppUpdateNotice() {
  const t = useT().app.appUpdate;
  const notesTitle = useT().app.releaseNotes.title;
  const loaded = useSettingsStore((s) => s.loaded);
  const enabled = useSettingsStore((s) => s.loaded && s.settings.checkUpdates);
  const { status, version, notes, progress, dismissed, updatedTo } = useUpdateStore();
  // Las de la versión instalada vienen dentro de la app (CHANGELOG.md).
  const updatedNotes = updatedTo ? (notesFor(updatedTo)?.groups ?? null) : null;
  const { check, install, dismiss, noteVersion, clearUpdated } = useUpdateStore.getState();

  // ¿Se actualizó desde la última vez que se abrió?
  useEffect(() => {
    if (!hasBackend() || !loaded) return;
    void getAppInfo()
      .then((app) => {
        if (!app.dev) noteVersion(app.version);
      })
      .catch(() => {});
  }, [loaded, noteVersion]);

  useEffect(() => {
    if (!hasBackend() || import.meta.env.DEV || !enabled) return;
    const first = window.setTimeout(() => void check(), FIRST_CHECK_MS);
    const every = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [enabled, check]);

  useEffect(() => {
    if (!updatedTo || updatedNotes) return;
    const timer = window.setTimeout(clearUpdated, UPDATED_MS);
    return () => window.clearTimeout(timer);
  }, [updatedTo, updatedNotes, clearUpdated]);

  const installing = status === "installing";
  const offering = !dismissed && version && (status === "available" || installing);

  if (!offering && !updatedTo) return null;

  const title = offering
    ? installing
      ? t.installing(progress === null ? null : Math.round(progress * 100))
      : t.available(version)
    : t.updated(updatedTo ?? "");
  const hint = offering ? (installing ? t.installingHint : t.availableHint) : t.updatedHint;
  const shownNotes = offering ? (installing ? null : notes) : updatedNotes;

  return (
    <div
      role="status"
      className={`absolute right-4 bottom-4 z-50 flex ${shownNotes ? "w-96" : "w-80"} max-w-[calc(100%-2rem)] flex-col gap-2 rounded-xl border border-navy-800 bg-navy-900 p-3.5 shadow-pop`}
    >
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="text-electric-400">
          ↑
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold text-body">{title}</span>
          <span className="text-ice/60 text-small">{hint}</span>
        </div>
      </div>
      {shownNotes && (
        <section
          aria-label={notesTitle}
          className="max-h-60 overflow-y-auto rounded-lg border border-navy-800 bg-navy-950/60 p-2.5 [scrollbar-width:thin]"
        >
          <ReleaseNotesList groups={shownNotes} />
        </section>
      )}
      {installing && (
        <div className="h-1 overflow-hidden rounded-full bg-navy-800">
          <div
            className={`h-full bg-electric-400 transition-[width] motion-reduce:transition-none ${progress === null ? "w-1/3 animate-pulse" : ""}`}
            style={progress === null ? undefined : { width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      )}
      {offering && !installing && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={dismiss}>
            {t.later}
          </Button>
          <Button onClick={() => void install()}>{t.install}</Button>
        </div>
      )}
      {!offering && (
        <div className="flex justify-end">
          <Button variant="ghost" onClick={clearUpdated}>
            {t.done}
          </Button>
        </div>
      )}
    </div>
  );
}
