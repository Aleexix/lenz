import { useEffect, useRef, useState } from "react";
import {
  type AgentProfile,
  type EnvVar,
  isValidEnvKey,
  MAX_PROFILES,
  newProfile,
  PROVIDER_IDS,
  type ProviderId,
  type Workdir,
} from "@/agents/profiles";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { CloseIcon, PlusIcon } from "@/components/ui/icons";
import { type Messages, useT } from "@/i18n/i18n";
import { type ClaudeLimits, claudeLimits, hasBackend, setClaudeStatusline } from "@/lib/ipc";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";
import { fieldClass, SectionHeader, SelectField } from "../SettingsControls";

type Text = Messages["settings"]["providers"];

const Chip = ({ tone, children }: { tone: "ok" | "info" | "warn"; children: string }) => {
  const tones = {
    ok: "border-ok/35 bg-ok/12 text-ok",
    info: "border-electric-400/30 bg-electric-400/10 text-electric-400",
    warn: "border-warn/35 bg-warn/12 text-warn",
  };
  return (
    <span className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] ${tones[tone]}`}>
      {children}
    </span>
  );
};

type CommandStatus = "found" | "missing" | "checking" | "desktopOnly";

/** Si el comando del perfil está instalado (lo busca el daemon en su PATH). */
function useCommandStatus(command: string): { status: CommandStatus; path: string | null } {
  const key = command.trim();
  const path = useCommandsStore((s) => s.paths[key]);
  if (!hasBackend()) return { status: "desktopOnly", path: null };
  if (!key) return { status: "missing", path: null };
  if (path === undefined) return { status: "checking", path: null };
  return path ? { status: "found", path } : { status: "missing", path: null };
}

const statusText = (p: Text, status: CommandStatus, command: string) =>
  ({
    found: p.found,
    missing: p.notFound,
    checking: p.checking,
    desktopOnly: p.desktopOnly,
  })[status](command.trim() || "—");

/** Proveedores: los perfiles de agentes que Lenz puede lanzar desde el lienzo. */
export function ProvidersSection() {
  const t = useT();
  const p = t.settings.providers;
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const defaultId = useSettingsStore((s) => s.settings.defaultProfile);
  const update = useSettingsStore((s) => s.update);
  const check = useCommandsStore((s) => s.check);
  const [openId, setOpenId] = useState<string | null>(
    () => (profiles.find((x) => x.id === defaultId) ?? profiles[0])?.id ?? null,
  );

  // Busca los comandos de todos los perfiles (y otra vez, con un respiro, si se edita uno).
  const commands = profiles.map((x) => x.command).join("\n");
  useEffect(() => {
    const timer = setTimeout(() => void check(commands.split("\n")), 400);
    return () => clearTimeout(timer);
  }, [commands, check]);

  const addProfile = () => {
    if (profiles.length >= MAX_PROFILES) return;
    const from = profiles.find((x) => x.id === openId) ?? profiles[0];
    const profile = newProfile(from, from ? p.copyOf(from.name) : p.newProfile);
    update({ profiles: [...profiles, profile] });
    setOpenId(profile.id);
  };

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeader title={t.settings.sections.providers} description={p.description} />
        <Button
          className="mb-3 flex items-center gap-1.5"
          onClick={addProfile}
          disabled={profiles.length >= MAX_PROFILES}
          title={profiles.length >= MAX_PROFILES ? p.full(MAX_PROFILES) : undefined}
        >
          <PlusIcon className="size-3.5" />
          {p.newProfile}
        </Button>
      </div>

      <div className="flex flex-col gap-2.5">
        {profiles.map((profile) => (
          <ProfileCard
            key={profile.id}
            profile={profile}
            open={profile.id === openId}
            isDefault={profile.id === defaultId}
            onOpen={() => setOpenId(profile.id === openId ? null : profile.id)}
            onRemove={() => {
              const rest = profiles.filter((x) => x.id !== profile.id);
              update({
                profiles: rest,
                ...(profile.id === defaultId ? { defaultProfile: rest[0]?.id ?? "" } : {}),
              });
              setOpenId(null);
            }}
          />
        ))}
      </div>
    </section>
  );
}

type ProfileCardProps = {
  profile: AgentProfile;
  open: boolean;
  isDefault: boolean;
  onOpen: () => void;
  onRemove: () => void;
};

function ProfileCard({ profile, open, isDefault, onOpen, onRemove }: ProfileCardProps) {
  const p = useT().settings.providers;
  const update = useSettingsStore((s) => s.update);
  const { status, path } = useCommandStatus(profile.command);
  const commandRef = useRef<HTMLInputElement>(null);
  const [focusCommand, setFocusCommand] = useState(false);

  useEffect(() => {
    if (open && focusCommand) {
      commandRef.current?.focus();
      setFocusCommand(false);
    }
  }, [open, focusCommand]);

  const summary =
    profile.env.length > 0
      ? `${statusText(p, status, profile.command)} · ${p.variables(profile.env.length)}`
      : statusText(p, status, profile.command);

  return (
    <div
      className={`overflow-hidden rounded-xl border transition-colors ${open ? "border-electric-400/30 bg-navy-900" : "border-electric-400/15"}`}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <ProviderLogo provider={profile.provider} size={open ? 22 : 18} />
        <div className="min-w-0 flex-1">
          <div
            className={`truncate ${open ? "font-semibold text-[14.5px]" : "font-medium text-[13.5px]"}`}
          >
            {profile.name}
          </div>
          <div
            className={`truncate font-mono text-[11.5px] ${status === "missing" ? "text-warn" : "text-ice/60"}`}
            title={path ?? undefined}
          >
            {summary}
          </div>
        </div>
        {status === "found" && <Chip tone="ok">{p.ready}</Chip>}
        {status === "missing" && <Chip tone="warn">{p.missing}</Chip>}
        {isDefault && <Chip tone="info">{p.default}</Chip>}
        {!open && status === "missing" ? (
          <Button
            variant="ghost"
            onClick={() => {
              setFocusCommand(true);
              onOpen();
            }}
          >
            {p.setPath}
          </Button>
        ) : (
          <Button variant="ghost" onClick={onOpen} aria-expanded={open}>
            {open ? p.close : p.edit}
          </Button>
        )}
      </div>

      {open && (
        <>
          <ProfileEditor profile={profile} commandRef={commandRef} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-electric-400/15 border-t bg-navy-975 px-4 py-3 text-[12.5px]">
            {profile.provider === "claude" && <StatuslineRow />}
            <div className="ml-auto flex items-center gap-2">
              {!isDefault && (
                <Button variant="ghost" onClick={() => update({ defaultProfile: profile.id })}>
                  {p.makeDefault}
                </Button>
              )}
              <Button
                variant="ghost"
                className="hover:border-err/50 hover:text-err"
                onClick={onRemove}
              >
                {p.remove}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

type ProfileEditorProps = {
  profile: AgentProfile;
  commandRef: React.RefObject<HTMLInputElement | null>;
};

function ProfileEditor({ profile, commandRef }: ProfileEditorProps) {
  const p = useT().settings.providers;
  const check = useCommandsStore((s) => s.check);
  const id = (field: string) => `profile-${profile.id}-${field}`;

  const patch = (changes: Partial<AgentProfile>) => {
    const { profiles } = useSettingsStore.getState().settings;
    useSettingsStore.getState().update({
      profiles: profiles.map((x) => (x.id === profile.id ? { ...x, ...changes } : x)),
    });
  };

  const providers = PROVIDER_IDS.map((value) => ({ value, label: p.providers[value] }));
  const workdirs = (["home", "fixed"] as const).map((value) => ({
    value,
    label: p.workdirs[value],
  }));

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 border-electric-400/15 border-t p-4">
      <Field label={p.name} htmlFor={id("name")}>
        <input
          id={id("name")}
          className={fieldClass}
          value={profile.name}
          maxLength={60}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </Field>
      <Field label={p.provider} htmlFor={id("provider")}>
        <SelectField
          id={id("provider")}
          options={providers}
          value={profile.provider}
          onChange={(value) => patch({ provider: value as ProviderId })}
          className="w-full"
        />
      </Field>
      <Field label={p.command} htmlFor={id("command")} hint={p.commandHint}>
        <div className="flex gap-1.5">
          <input
            ref={commandRef}
            id={id("command")}
            className={`${fieldClass} min-w-0 flex-1 font-mono`}
            value={profile.command}
            spellCheck={false}
            onChange={(e) => patch({ command: e.target.value })}
          />
          {hasBackend() && (
            <Button variant="ghost" onClick={() => void check([profile.command], true)}>
              {p.recheck}
            </Button>
          )}
        </div>
      </Field>
      <Field label={p.args} htmlFor={id("args")}>
        <input
          id={id("args")}
          className={`${fieldClass} font-mono`}
          placeholder={p.argsPlaceholder}
          value={profile.args}
          spellCheck={false}
          onChange={(e) => patch({ args: e.target.value })}
        />
      </Field>
      <div className="col-span-2 grid grid-cols-[minmax(0,220px)_minmax(0,1fr)] gap-x-2 gap-y-1.5">
        <label htmlFor={id("workdir")} className="col-span-2 text-ice/70 text-xs">
          {p.workdir}
        </label>
        <SelectField
          id={id("workdir")}
          options={workdirs}
          value={profile.workdir}
          onChange={(value) => patch({ workdir: value as Workdir })}
          className={profile.workdir === "fixed" ? "w-full" : "col-span-2 w-full"}
        />
        {profile.workdir === "fixed" && (
          <input
            aria-label={p.cwdPlaceholder}
            className={`${fieldClass} font-mono`}
            placeholder={p.cwdPlaceholder}
            value={profile.cwd}
            spellCheck={false}
            onChange={(e) => patch({ cwd: e.target.value })}
          />
        )}
      </div>
      <EnvEditor env={profile.env} onChange={(env) => patch({ env })} />
    </div>
  );
}

type FieldProps = { label: string; htmlFor: string; hint?: string; children: React.ReactNode };

function Field({ label, htmlFor, hint, children }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-ice/70 text-xs">
        {label}
      </label>
      {children}
      {hint && <span className="text-[11.5px] text-ice/45">{hint}</span>}
    </div>
  );
}

/** Variables de entorno del perfil: nombre y valor (oculto, suelen ser claves de API). */
function EnvEditor({ env, onChange }: { env: EnvVar[]; onChange: (env: EnvVar[]) => void }) {
  const p = useT().settings.providers;
  const [shown, setShown] = useState<Set<number>>(new Set());
  const set = (i: number, changes: Partial<EnvVar>) =>
    onChange(env.map((v, j) => (j === i ? { ...v, ...changes } : v)));

  const toggle = (i: number) =>
    setShown((s) => {
      const next = new Set(s);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-ice/70 text-xs">{p.env}</span>
        {env.length > 0 && <span className="text-[11.5px] text-ice/45">{p.envNote}</span>}
      </div>
      {env.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-electric-400/30 border-dashed px-3 py-2.5">
          <span className="text-[12.5px] text-ice/60">{p.noEnv}</span>
          <Button variant="ghost" onClick={() => onChange([{ key: "", value: "" }])}>
            {p.addVariable}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {env.map((v, i) => {
            const invalid = v.key !== "" && !isValidEnvKey(v.key);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: las filas no tienen id y no se reordenan
              <div key={i} className="flex flex-col gap-1">
                <div className="flex gap-1.5">
                  <input
                    aria-label={p.envKeyLabel(i + 1)}
                    aria-invalid={invalid}
                    className={`${fieldClass} w-[38%] min-w-0 font-mono ${invalid ? "border-err/60" : ""}`}
                    placeholder={p.envKey}
                    value={v.key}
                    spellCheck={false}
                    onChange={(e) => set(i, { key: e.target.value.trim() })}
                  />
                  <input
                    aria-label={p.envValueLabel(i + 1)}
                    type={shown.has(i) ? "text" : "password"}
                    autoComplete="off"
                    className={`${fieldClass} min-w-0 flex-1 font-mono`}
                    placeholder={p.envValue}
                    value={v.value}
                    spellCheck={false}
                    onChange={(e) => set(i, { value: e.target.value })}
                  />
                  <Button variant="ghost" onClick={() => toggle(i)}>
                    {shown.has(i) ? p.hideValue : p.showValue}
                  </Button>
                  <button
                    type="button"
                    aria-label={p.removeVariable(v.key || p.envKey)}
                    title={p.removeVariable(v.key || p.envKey)}
                    onClick={() => {
                      onChange(env.filter((_, j) => j !== i));
                      setShown(new Set());
                    }}
                    className="grid size-[34px] flex-none cursor-pointer place-items-center rounded-lg border border-navy-800 bg-transparent text-ice/60 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
                  >
                    <CloseIcon className="size-3.5" />
                  </button>
                </div>
                {invalid && <span className="text-[11.5px] text-err">{p.envInvalid}</span>}
              </div>
            );
          })}
          <Button
            variant="ghost"
            className="self-start"
            onClick={() => onChange([...env, { key: "", value: "" }])}
          >
            {p.addVariable}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Estado de la línea de estado de Lenz en Claude Code (da los % del plan). */
function StatuslineRow() {
  const p = useT().settings.providers;
  const [limits, setLimits] = useState<ClaudeLimits | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasBackend()) return;
    claudeLimits()
      .then(setLimits)
      .catch(() => setLimits(null));
  }, []);

  if (!hasBackend()) return null;
  const connected = limits?.connected ?? false;
  const state = limits?.conflict ? p.limitsConflict : connected ? p.limitsOn : p.limitsOff;

  const toggle = () => {
    setBusy(true);
    setClaudeStatusline(!connected)
      .then(setLimits)
      .catch((error: unknown) => console.warn("set_claude_statusline", error))
      .finally(() => setBusy(false));
  };

  return (
    <span className="flex items-center gap-2">
      <span className={`size-[7px] rounded-full ${connected ? "bg-ok" : "bg-ice/30"}`} />
      {p.limits}
      <span className="font-mono text-[11px] text-ice/50">· {state}</span>
      {!limits?.conflict && (
        <button
          type="button"
          disabled={busy || !limits}
          onClick={toggle}
          className="cursor-pointer bg-transparent text-[12.5px] text-electric-400 hover:text-ice disabled:opacity-40"
        >
          {connected ? p.disconnect : p.connect}
        </button>
      )}
    </span>
  );
}
