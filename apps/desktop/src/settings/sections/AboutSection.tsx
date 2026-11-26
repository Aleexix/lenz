import { useEffect, useState } from "react";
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
        <div className="flex items-center gap-2 font-medium text-sm">
          {a.updates}
          <span className="rounded-md border border-electric-400/30 bg-electric-400/10 px-1.5 py-px font-mono text-caption text-electric-400">
            {a.soon}
          </span>
        </div>
        <SettingRow label={a.checkUpdates} description={a.updatesHint}>
          <Button variant="ghost" disabled>
            {a.checkUpdates}
          </Button>
        </SettingRow>
        <SettingRow label={a.autoUpdate} description={a.autoUpdateHint}>
          <Toggle checked={false} onChange={() => {}} label={a.autoUpdate} disabled />
        </SettingRow>
      </div>
    </section>
  );
}
