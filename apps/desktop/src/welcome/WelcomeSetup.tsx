import { type ReactNode, useEffect, useState } from "react";
import { ensureNotifyPermission } from "@/agents/alerts";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { LANGUAGES, useT } from "@/i18n/i18n";
import { Toggle } from "@/settings/SettingsControls";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";

const STEPS = ["language", "agents", "alerts"] as const;

/** Configuración de la primera vez, en una tarjeta con 3 pasos. Todo se guarda al momento. */
export function WelcomeSetup({ onDone }: { onDone: () => void }) {
  const t = useT().welcome;
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;

  const next = () => {
    if (!last) return setStep(step + 1);
    // macOS pide permiso para notificar: mejor ahora que en medio del primer aviso.
    if (useSettingsStore.getState().settings.notify) void ensureNotifyPermission();
    onDone();
  };

  return (
    <div className="flex w-[400px] max-w-[calc(100vw-2rem)] flex-col gap-5 rounded-2xl border border-navy-800 bg-navy-900 p-6 shadow-pop">
      <div className="flex items-center gap-1.5">
        {STEPS.map((id, i) => (
          <span
            key={id}
            className={`h-[3px] flex-1 rounded-full transition-colors motion-reduce:transition-none ${i <= step ? "bg-electric-400" : "bg-navy-800"}`}
          />
        ))}
        <span className="ml-2 font-mono text-caption text-ice/60 tabular-nums">
          {t.step(step + 1, STEPS.length)}
        </span>
      </div>

      <div
        key={step}
        className="flex animate-[lenz-step-in_0.28s_ease-out] flex-col gap-3 motion-reduce:animate-none"
      >
        {STEPS[step] === "language" && <LanguageStep />}
        {STEPS[step] === "agents" && <AgentsStep />}
        {STEPS[step] === "alerts" && <AlertsStep />}
      </div>

      <div className="flex justify-between gap-2">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
          {t.back}
        </Button>
        <Button onClick={next}>{last ? t.start : t.next}</Button>
      </div>
    </div>
  );
}

function StepTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="m-0 font-semibold text-lg">{title}</h2>
      {hint && <p className="m-0 text-body text-ice/60">{hint}</p>}
    </div>
  );
}

function Choice({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-body transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 motion-reduce:transition-none ${pressed ? "border-electric-400 bg-electric-400/12" : "border-navy-800 bg-navy-950 hover:border-ice/25"}`}
    >
      {children}
    </button>
  );
}

function LanguageStep() {
  const t = useT().welcome.language;
  const language = useSettingsStore((s) => s.settings.language);
  return (
    <>
      <StepTitle title={t.title} hint={t.hint} />
      <div className="grid grid-cols-2 gap-2">
        {LANGUAGES.map((l) => (
          <Choice
            key={l.value}
            pressed={language === l.value}
            onClick={() => useSettingsStore.getState().update({ language: l.value })}
          >
            {l.label}
          </Choice>
        ))}
      </div>
    </>
  );
}

function AgentsStep() {
  const t = useT().welcome.agents;
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const defaultId = useSettingsStore((s) => s.settings.defaultProfile);
  const paths = useCommandsStore((s) => s.paths);
  const status = (command: string) => {
    const path = paths[command.trim()];
    return path === undefined ? "checking" : path ? "found" : "missing";
  };
  const installed = profiles.filter((p) => status(p.command) === "found");

  useEffect(() => {
    void useCommandsStore.getState().check(profiles.map((p) => p.command));
  }, [profiles]);

  // Si el principal no está instalado, queda el primero que sí.
  useEffect(() => {
    const first = installed[0];
    if (first && !installed.some((p) => p.id === defaultId))
      useSettingsStore.getState().update({ defaultProfile: first.id });
  }, [installed, defaultId]);

  const searching = profiles.some((p) => status(p.command) === "checking");

  return (
    <>
      <StepTitle title={t.title} hint={t.hint} />
      <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
        {profiles.map((p) => {
          const state = status(p.command);
          const label = (
            <>
              <ProviderLogo provider={p.provider} size={16} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{p.name}</span>
                <span
                  className={`font-mono text-caption ${state === "found" ? "text-ok" : "text-ice/50"}`}
                >
                  {state === "found" ? t.found : state === "missing" ? t.missing : t.searching}
                </span>
              </span>
            </>
          );
          return state === "found" ? (
            <Choice
              key={p.id}
              pressed={p.id === defaultId}
              onClick={() => useSettingsStore.getState().update({ defaultProfile: p.id })}
            >
              {label}
            </Choice>
          ) : (
            <div
              key={p.id}
              className="flex items-center gap-3 rounded-lg border border-navy-800 px-3 py-2.5 text-body text-ice/60"
            >
              {label}
            </div>
          );
        })}
      </div>
      {!searching && installed.length === 0 && <p className="m-0 text-small text-warn">{t.none}</p>}
    </>
  );
}

function AlertsStep() {
  const t = useT().welcome.alerts;
  const notify = useSettingsStore((s) => s.settings.notify);
  const sound = useSettingsStore((s) => s.settings.sound);
  const { update } = useSettingsStore.getState();
  return (
    <>
      <StepTitle title={t.title} />
      <ToggleRow label={t.notify} hint={t.notifyHint}>
        <Toggle checked={notify} onChange={(on) => update({ notify: on })} label={t.notify} />
      </ToggleRow>
      <ToggleRow label={t.sound} hint={t.soundHint}>
        <Toggle checked={sound} onChange={(on) => update({ sound: on })} label={t.sound} />
      </ToggleRow>
    </>
  );
}

function ToggleRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-lg border border-navy-800 bg-navy-950 px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-body">{label}</span>
        <span className="text-ice/60 text-small">{hint}</span>
      </div>
      {children}
    </div>
  );
}
