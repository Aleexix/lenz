import { useEffect, useState } from "react";
import { ReleaseNotesList } from "@/app/ReleaseNotesList";
import { notesFor, RELEASES } from "@/app/release-notes";
import { BrandMark } from "@/components/ui/BrandMark";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import {
  type AppInfo,
  type DaemonInfo,
  getAppInfo,
  getDaemonInfo,
  hasBackend,
  openDataFolder,
} from "@/lib/ipc";
import { diagnostics } from "@/settings/diagnostics";
import { usePerfStore } from "@/stores/perf-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUpdateStore } from "@/stores/update-store";
import { SettingRow, Toggle } from "../SettingsControls";

/** Acerca de: versiones de la app y del daemon, diagnóstico, datos y actualizaciones. */
export function AboutSection() {
  const t = useT();
  const a = t.settings.about;
  const backend = hasBackend();
  const [app, setApp] = useState<AppInfo | null>(null);
  const [daemon, setDaemon] = useState<DaemonInfo | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const perfOpen = usePerfStore((s) => s.open);
  const checkUpdates = useSettingsStore((s) => s.settings.checkUpdates);
  const update = useUpdateStore();
  // Las de la versión que corre; en desarrollo, las de la última del CHANGELOG.
  const current = (app && !app.dev ? notesFor(app.version) : null) ?? RELEASES[0] ?? null;
  const older = RELEASES.filter((r) => r !== current);
  const updateText =
    update.status === "checking"
      ? a.checking
      : update.status === "current"
        ? a.current
        : update.status === "available" && update.version
          ? a.available(update.version)
          : update.status === "error"
            ? a.checkFailed
            : null;

  useEffect(() => {
    if (!backend) return;
    getAppInfo()
      .then(setApp)
      .catch(() => setApp(null));
    getDaemonInfo()
      .then(setDaemon)
      .catch(() => setDaemon(null));
  }, [backend]);

  // El aviso de copiado o error se va solo.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  const copy = () => {
    const text = diagnostics(app, daemon, useSettingsStore.getState().settings);
    navigator.clipboard
      .writeText(text)
      .then(() => setStatus({ ok: true, text: a.copied }))
      .catch(() => setStatus({ ok: false, text: a.copyFailed }));
  };

  const openData = () => {
    openDataFolder().catch(() => setStatus({ ok: false, text: a.openDataFailed }));
  };

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center gap-[18px] pt-2 pb-1">
        <BrandMark className="w-16 text-ice" />
        <div>
          <div className="font-semibold text-[40px] leading-none tracking-[-0.055em]">Lenz</div>
          <div className="mt-1.5 text-ice/70 text-sm">{t.home.tagline}</div>
        </div>
      </div>

      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 rounded-xl border border-electric-400/20 p-4 text-body">
        <dt className="text-ice/60">{a.app}</dt>
        <dd className="m-0 flex flex-wrap items-center gap-2 font-mono">
          {app ? `v${app.version}` : a.devVersion}
          {app && (
            <span
              className={`rounded-md border px-1.5 py-px text-caption ${app.dev ? "border-warn/35 bg-warn/12 text-warn" : "border-ok/35 bg-ok/12 text-ok"}`}
            >
              {app.dev ? a.dev : a.release}
            </span>
          )}
        </dd>
        <dt className="text-ice/60">{a.daemon}</dt>
        <dd className="m-0 font-mono" title={daemon?.buildId}>
          {daemon
            ? `v${daemon.version} · ${a.protocol(daemon.protocolVersion)}`
            : backend
              ? a.daemonOff
              : "—"}
        </dd>
        <dt className="text-ice/60">{a.system}</dt>
        <dd className="m-0 font-mono">{app ? `${app.os} · ${app.arch}` : a.browserOnly}</dd>
      </dl>

      {current && (
        <div className="flex flex-col gap-2.5">
          <div className="font-medium text-sm">{a.whatsNew(current.version)}</div>
          <div className="rounded-xl border border-electric-400/20 p-4">
            <ReleaseNotesList groups={current.groups} />
          </div>
          {older.length > 0 && (
            <details className="group rounded-xl border border-navy-800 px-4 py-2.5">
              <summary className="cursor-pointer text-ice/70 text-small hover:text-ice">
                {a.olderVersions}
              </summary>
              <div className="mt-3 flex flex-col gap-4">
                {older.map((r) => (
                  <div key={r.version} className="flex flex-col gap-2">
                    <div className="font-mono font-semibold text-caption text-ice/60">
                      v{r.version}
                    </div>
                    <ReleaseNotesList groups={r.groups} />
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <div className="flex flex-col">
        <SettingRow label={a.perfMeter} description={a.perfMeterHint}>
          <Toggle
            checked={perfOpen}
            onChange={(on) => usePerfStore.getState().setOpen(on)}
            label={a.perfMeter}
          />
        </SettingRow>
        <SettingRow label={a.copyDiagnostics} description={a.diagnosticsHint}>
          <span className="flex items-center gap-3">
            {status && (
              <span role="status" className={`text-small ${status.ok ? "text-ok" : "text-err"}`}>
                {status.text}
              </span>
            )}
            <Button variant="ghost" onClick={copy}>
              {a.copyDiagnostics}
            </Button>
          </span>
        </SettingRow>
        {backend && (
          <SettingRow label={a.openData} description={a.openDataHint}>
            <Button variant="ghost" onClick={openData}>
              {a.openData}
            </Button>
          </SettingRow>
        )}
      </div>

      <div className="flex flex-col">
        <div className="font-medium text-sm">{a.updates}</div>
        <SettingRow
          label={a.checkUpdates}
          description={app && !app.dev ? a.updatesHint : a.updatesDev}
        >
          <span className="flex items-center gap-3">
            {updateText && (
              <span
                role="status"
                className={`text-small ${update.status === "error" ? "text-err" : update.status === "available" ? "text-electric-400" : "text-ice/60"}`}
              >
                {updateText}
              </span>
            )}
            {update.status === "available" || update.status === "installing" ? (
              <Button
                variant="ghost"
                disabled={update.status === "installing"}
                onClick={() => void update.install()}
              >
                {update.status === "installing" ? a.installing : a.install}
              </Button>
            ) : (
              <Button
                variant="ghost"
                disabled={!app || app.dev || update.status === "checking"}
                onClick={() => void update.check()}
              >
                {a.checkUpdates}
              </Button>
            )}
          </span>
        </SettingRow>
        <SettingRow label={a.autoCheck} description={a.autoCheckHint}>
          <Toggle
            checked={checkUpdates}
            onChange={(on) => useSettingsStore.getState().update({ checkUpdates: on })}
            label={a.autoCheck}
          />
        </SettingRow>
      </div>
    </section>
  );
}
