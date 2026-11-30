/**
 * Perfiles de agentes (Ajustes > Proveedores): qué CLI lanzar, con qué argumentos,
 * variables de entorno y carpeta. Se guardan con el resto de los ajustes en el daemon.
 */

export type ProviderId = "claude" | "codex" | "antigravity" | "custom";

export const PROVIDER_IDS: readonly ProviderId[] = ["claude", "codex", "antigravity", "custom"];

export type EnvVar = { key: string; value: string };

export type Workdir = "home" | "fixed";

export type AgentProfile = {
  id: string;
  name: string;
  /** Para el logo y para saber qué agente es (límites, uso). */
  provider: ProviderId;
  /** Programa: un nombre del PATH (`claude`) o una ruta. */
  command: string;
  /** Argumentos como se escriben en la terminal; las comillas agrupan. */
  args: string;
  env: EnvVar[];
  /** `home`: la carpeta del usuario; `fixed`: `cwd`. */
  workdir: Workdir;
  cwd: string;
};

/** Perfiles con los que arranca Lenz. Se pueden editar; si se borran, vuelven a estar disponibles al restablecer. */
export const BUILTIN_PROFILES: readonly AgentProfile[] = [
  base("claude", "Claude Code", "claude", "claude"),
  base("codex", "Codex", "codex", "codex"),
  base("antigravity", "Antigravity", "antigravity", "agy"),
];

function base(id: string, name: string, provider: ProviderId, command: string): AgentProfile {
  return { id, name, provider, command, args: "", env: [], workdir: "home", cwd: "" };
}

export const MAX_PROFILES = 24;

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const isValidEnvKey = (key: string) => ENV_KEY.test(key);

/** Parte los argumentos como una shell sencilla: espacios separan, comillas agrupan. */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let has = false;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || current) out.push(current);
      current = "";
      has = false;
    } else {
      current += ch;
    }
  }
  if (has || current) out.push(current);
  return out;
}

/** Lo que el daemon necesita para lanzar el perfil. */
export function launchSpec(profile: AgentProfile) {
  return {
    command: [profile.command.trim(), ...splitArgs(profile.args)],
    env: profile.env
      .filter((v) => isValidEnvKey(v.key))
      .map((v) => [v.key, v.value] as [string, string]),
    cwd: profile.workdir === "fixed" && profile.cwd.trim() ? profile.cwd.trim() : null,
    title: profile.name.trim() || profile.command.trim(),
  };
}

const ANTIGRAVITY = BUILTIN_PROFILES.find((p) => p.id === "antigravity") as AgentProfile;

/** El perfil de fábrica de Gemini CLI de versiones anteriores, sin cambios del usuario. */
const isOldGemini = (id: string, command: string, d: Record<string, unknown>) =>
  id === "gemini" &&
  command === "gemini" &&
  !d.args &&
  !(Array.isArray(d.env) && d.env.length > 0) &&
  d.workdir !== "fixed";

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Lee un perfil guardado; `null` si no sirve. */
export function parseProfile(raw: unknown): AgentProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const id = str(d.id, 64);
  // Un comando vacío se conserva (el usuario lo está editando): el perfil sale como "no encontrado".
  const command = str(d.command, 1024).trim();
  if (!id) return null;
  // Gemini CLI salió de los perfiles de fábrica: el suyo, sin tocar, pasa a ser el de Antigravity.
  if (isOldGemini(id, command, d)) return { ...ANTIGRAVITY, env: [] };
  const provider = PROVIDER_IDS.includes(d.provider as ProviderId)
    ? (d.provider as ProviderId)
    : "custom";
  const env = Array.isArray(d.env)
    ? d.env
        .map((v) =>
          v && typeof v === "object"
            ? {
                key: str((v as EnvVar).key, 128),
                value: str((v as EnvVar).value, 8192),
              }
            : null,
        )
        .filter((v): v is EnvVar => v !== null)
        .slice(0, 64)
    : [];
  return {
    id,
    name: str(d.name, 60) || command || id,
    provider,
    command,
    args: str(d.args, 4096),
    env,
    workdir: d.workdir === "fixed" ? "fixed" : "home",
    cwd: str(d.cwd, 4096),
  };
}

/** Un perfil nuevo basado en otro (p. ej. Claude Code con otras variables). */
export function newProfile(from: AgentProfile | undefined, name: string): AgentProfile {
  const source = from ?? BUILTIN_PROFILES[0];
  return {
    ...(source as AgentProfile),
    env: source?.env.map((v) => ({ ...v })) ?? [],
    id: `profile-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
  };
}
