import { t } from "@/i18n/i18n";
import type { AccountLimits, ClaudeLimits, LimitWindow, UsageBucket } from "@/lib/ipc";
import { bucketCost, type CostParts, cacheSavings, costTotal } from "./pricing";

export type Tokens = { input: number; output: number; cacheWrite: number; cacheRead: number };

type UsageSummary = {
  /** Últimas 5 horas (la ventana de límites de Claude), por horas completas. */
  window: Tokens;
  today: Tokens;
  /** Tokens de hoy por modelo, de mayor a menor. */
  models: { model: string; tokens: number }[];
  lastModel: string | null;
  lastMs: number | null;
  /** Tokens nuevos de hoy por hora local (24 casillas, la 0 es medianoche). */
  hourly: number[];
  /** Lo mismo de ayer, para comparar. */
  yesterdayHourly: number[];
  /** Tokens nuevos de ayer hasta la misma hora que ahora. */
  yesterdaySoFar: number;
  /** Respuestas de los agentes hoy. */
  responsesToday: number;
  /** Costo estimado de hoy a precio de API, por parte (USD). */
  costToday: CostParts;
  /** Costo estimado de ayer hasta la misma hora que ahora (USD). */
  costYesterdaySoFar: number;
  /** Lo que se ahorró hoy por leer de caché (USD). */
  savedToday: number;
  /** Tokens nuevos de hoy de modelos sin precio conocido (no entran en el costo). */
  unpricedToday: number;
  /** Costo de hoy por modelo, de mayor a menor. */
  modelCosts: { model: string; cost: number }[];
  /** Herramientas que usaron los agentes hoy, de la más usada a la menos. */
  tools: { name: string; count: number }[];
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Duración de las ventanas de límites de Claude. */
export const SESSION_SPAN_MS = 5 * HOUR_MS;
export const WEEK_SPAN_MS = 7 * DAY_MS;

export type Pace =
  /** Ya llegó al 100 %. */
  | { kind: "full" }
  /** A este ritmo llega al límite antes del reinicio, en `at`. */
  | { kind: "hits"; at: number }
  /** Llega al reinicio sin tocar el límite: terminaría en `percent`. */
  | { kind: "ok"; percent: number };

/**
 * Proyecta una ventana del plan (`span` = 5 h o 7 días) al ritmo de uso que lleva:
 * lo usado dividido por lo que pasó desde que empezó la ventana.
 */
export function limitPace(window: LimitWindow, span: number, now = Date.now()): Pace | null {
  if (window.usedPercent >= 100) return { kind: "full" };
  if (window.resetsAtMs === null || window.resetsAtMs <= now) return null;
  // Con menos de 5 minutos (o 1 hora, en la semana) el ritmo todavía no dice nada.
  const passed = now - (window.resetsAtMs - span);
  if (passed < Math.max(5 * 60_000, span / 168)) return null;
  const rate = window.usedPercent / passed;
  if (rate <= 0) return { kind: "ok", percent: window.usedPercent };
  const at = now + (100 - window.usedPercent) / rate;
  if (at < window.resetsAtMs) return { kind: "hits", at };
  return { kind: "ok", percent: window.usedPercent + rate * (window.resetsAtMs - now) };
}
export const WINDOW_MS = 5 * HOUR_MS;

const zero = (): Tokens => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
const zeroCost = (): CostParts => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });

const addCost = (total: CostParts, c: CostParts) => {
  total.input += c.input;
  total.output += c.output;
  total.cacheWrite += c.cacheWrite;
  total.cacheRead += c.cacheRead;
};

const add = (t: Tokens, b: UsageBucket) => {
  t.input += b.input;
  t.output += b.output;
  t.cacheWrite += b.cacheWrite;
  t.cacheRead += b.cacheRead;
};

/** Tokens que cuentan como trabajo nuevo: entrada, salida y caché escrita (sin la leída). */
export const fresh = (t: Tokens) => t.input + t.output + t.cacheWrite;

/** Medianoche local de hoy, en ms. */
export function startOfToday(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function summarize(buckets: UsageBucket[], now = Date.now()): UsageSummary {
  const window = zero();
  const today = zero();
  const byModel = new Map<string, number>();
  const midnight = startOfToday(now);
  // Por horas completas: la hora en curso y las 4 anteriores.
  const windowStart = now - (now % HOUR_MS) - WINDOW_MS + HOUR_MS;
  let last: UsageBucket | null = null;
  const hourly = Array.from({ length: 24 }, () => 0);
  const yesterdayHourly = Array.from({ length: 24 }, () => 0);
  const yesterday = midnight - DAY_MS;
  let yesterdaySoFar = 0;
  let responsesToday = 0;
  const costToday = zeroCost();
  let costYesterdaySoFar = 0;
  let savedToday = 0;
  let unpricedToday = 0;
  const modelCost = new Map<string, number>();
  const toolCount = new Map<string, number>();

  for (const b of buckets) {
    if (b.lastMs < midnight && b.hourMs >= yesterday) {
      const tokens = b.input + b.output + b.cacheWrite;
      const hour = new Date(b.hourMs).getHours();
      yesterdayHourly[hour] = (yesterdayHourly[hour] ?? 0) + tokens;
      if (b.hourMs - yesterday <= now - midnight) {
        yesterdaySoFar += tokens;
        const cost = bucketCost(b);
        if (cost) costYesterdaySoFar += costTotal(cost);
      }
    }
    if (b.lastMs >= midnight) {
      add(today, b);
      responsesToday += b.responses ?? 0;
      const cost = bucketCost(b);
      if (cost) {
        addCost(costToday, cost);
        modelCost.set(b.model, (modelCost.get(b.model) ?? 0) + costTotal(cost));
        savedToday += cacheSavings(b);
      } else {
        unpricedToday += b.input + b.output + b.cacheWrite;
      }
      for (const [name, count] of Object.entries(b.tools ?? {})) {
        toolCount.set(name, (toolCount.get(name) ?? 0) + count);
      }
      byModel.set(b.model, (byModel.get(b.model) ?? 0) + b.input + b.output + b.cacheWrite);
      const hour = new Date(Math.max(b.hourMs, midnight)).getHours();
      hourly[hour] = (hourly[hour] ?? 0) + b.input + b.output + b.cacheWrite;
    }
    if (b.hourMs >= windowStart) add(window, b);
    if (!last || b.lastMs > last.lastMs) last = b;
  }

  return {
    window,
    today,
    models: [...byModel.entries()]
      .map(([model, tokens]) => ({ model, tokens }))
      .sort((a, b) => b.tokens - a.tokens),
    lastModel: last?.model ?? null,
    lastMs: last?.lastMs ?? null,
    hourly,
    yesterdayHourly,
    yesterdaySoFar,
    responsesToday,
    costToday,
    costYesterdaySoFar,
    savedToday,
    unpricedToday,
    modelCosts: [...modelCost.entries()]
      .map(([model, cost]) => ({ model, cost }))
      .sort((a, b) => b.cost - a.cost),
    tools: [...toolCount.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** `key`: el agente, o agente y cuenta (`claude:<carpeta>`) si informa la cuenta. */
export type ProviderUsage = {
  key: string;
  provider: string;
  account: string | null;
  summary: UsageSummary;
};

/** Lo que gastó hoy una conversación de Claude Code (tokens nuevos, sin la caché leída). */
export type ConversationUsage = {
  provider: string;
  today: number;
  output: number;
  responses: number;
  lastMs: number;
  /** Modelo con más tokens hoy en esa conversación. */
  model: string;
  /** Costo estimado de hoy (USD); 0 si el modelo no tiene precio. */
  cost: number;
  /** Herramienta que más usó hoy, con sus llamadas. */
  topTool: { name: string; count: number } | null;
};

/**
 * Uso de hoy por conversación (`UsageBucket.conversation`): así las métricas dicen cuánto gastó
 * cada terminal con su nombre. Lo que no trae conversación (Codex) no entra.
 */
export function usageByConversation(
  buckets: UsageBucket[],
  now = Date.now(),
): Record<string, ConversationUsage> {
  const midnight = startOfToday(now);
  const result: Record<string, ConversationUsage> = {};
  const models = new Map<string, Map<string, number>>();
  const tools = new Map<string, Map<string, number>>();
  for (const b of buckets) {
    if (!b.conversation || b.lastMs < midnight) continue;
    const tokens = b.input + b.output + b.cacheWrite;
    const entry = result[b.conversation] ?? {
      provider: b.provider,
      today: 0,
      output: 0,
      responses: 0,
      lastMs: 0,
      model: b.model,
      cost: 0,
      topTool: null,
    };
    entry.today += tokens;
    entry.output += b.output;
    entry.responses += b.responses ?? 0;
    entry.lastMs = Math.max(entry.lastMs, b.lastMs);
    const cost = bucketCost(b);
    if (cost) entry.cost += costTotal(cost);
    result[b.conversation] = entry;
    const toolsOf = tools.get(b.conversation) ?? new Map<string, number>();
    for (const [name, count] of Object.entries(b.tools ?? {})) {
      toolsOf.set(name, (toolsOf.get(name) ?? 0) + count);
    }
    tools.set(b.conversation, toolsOf);
    const byModel = models.get(b.conversation) ?? new Map<string, number>();
    byModel.set(b.model, (byModel.get(b.model) ?? 0) + tokens);
    models.set(b.conversation, byModel);
  }
  for (const [conversation, byModel] of models) {
    const top = [...byModel.entries()].sort((a, b) => b[1] - a[1])[0];
    const entry = result[conversation];
    if (top && entry) entry.model = top[0];
  }
  for (const [conversation, byTool] of tools) {
    const top = [...byTool.entries()].sort((a, b) => b[1] - a[1])[0];
    const entry = result[conversation];
    if (top && entry) entry.topTool = { name: top[0], count: top[1] };
  }
  return result;
}

/** Un resumen por agente (y por cuenta de Claude Code), del usado más recientemente al menos. */
export function summarizeByProvider(buckets: UsageBucket[], now = Date.now()): ProviderUsage[] {
  const groups = new Map<string, UsageBucket[]>();
  for (const b of buckets) {
    const key = b.account ? `${b.provider}:${b.account}` : b.provider;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      provider: list[0]?.provider ?? key,
      account: list[0]?.account ?? null,
      summary: summarize(list, now),
    }))
    .sort((a, b) => (b.summary.lastMs ?? 0) - (a.summary.lastMs ?? 0));
}

/** Las cuentas de Claude Code con sus límites. Un daemon viejo solo informa una, sin id. */
export function claudeAccounts(limits: ClaudeLimits | null): AccountLimits[] {
  if (!limits) return [];
  if (limits.accounts && limits.accounts.length > 0) return limits.accounts;
  const { connected, conflict, updatedMs, fiveHour, sevenDay } = limits;
  return [{ id: "", name: null, email: null, connected, conflict, updatedMs, fiveHour, sevenDay }];
}

/** Nombre corto de una cuenta: el de su carpeta (`trabajo`) o «Principal» para `~/.claude`. */
export function accountName(account: Pick<AccountLimits, "name"> | undefined): string {
  return account?.name ?? t().canvas.usage.mainAccount;
}

/** Los límites de la cuenta de un resumen de Claude Code (o los de la única cuenta). */
export function accountOf(accounts: AccountLimits[], account: string | null) {
  return (
    accounts.find((a) => a.id === account) ?? (accounts.length === 1 ? accounts[0] : undefined)
  );
}

/** `claude-opus-5-5` → `Opus 5.5`; `claude-3-5-sonnet-20241022` → `Sonnet 3.5`. */
export function modelName(id: string): string {
  const modern = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (modern?.[1] && modern[2]) {
    const name = modern[1].charAt(0).toUpperCase() + modern[1].slice(1);
    return `${name} ${modern[2]}${modern[3] ? `.${modern[3]}` : ""}`;
  }
  const legacy = /^claude-(\d+)(?:-(\d))?-([a-z]+)/.exec(id);
  if (legacy?.[1] && legacy[3]) {
    const name = legacy[3].charAt(0).toUpperCase() + legacy[3].slice(1);
    return `${name} ${legacy[1]}${legacy[2] ? `.${legacy[2]}` : ""}`;
  }
  const gpt = /^gpt-([\d.]+o?)(?:-(.+))?$/.exec(id);
  if (gpt?.[1]) {
    const rest = (gpt[2] ?? "")
      .split("-")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return `GPT-${gpt[1]}${rest ? ` ${rest}` : ""}`;
  }
  return id;
}

/** 950 → `950`; 12 300 → `12.3 k`; 4 200 000 → `4.2 M`. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} k`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)} M`;
}

/** "en 2 h 13 min · 14:30" o, si falta más de un día, "el lun 09:00". */
export function resetsIn(at: number, now = Date.now()): string {
  const m = t();
  const min = Math.max(0, Math.round((at - now) / 60_000));
  const clock = new Intl.DateTimeFormat(m.locale, { hour: "2-digit", minute: "2-digit" }).format(
    at,
  );
  if (min >= 24 * 60) {
    const day = new Intl.DateTimeFormat(m.locale, { weekday: "short" }).format(at);
    return m.time.onDay(day.replace(".", ""), clock);
  }
  const h = Math.floor(min / 60);
  const left = h > 0 ? `${h} h ${min % 60} min` : `${min} min`;
  return m.time.inDuration(left, clock);
}

/** "hace 3 min", "hace 2 h", "ahora". */
export function timeAgo(ms: number, now = Date.now()): string {
  const m = t();
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return m.time.now;
  if (min < 60) return m.time.minutesAgo(min);
  const h = Math.floor(min / 60);
  return h < 24 ? m.time.hoursAgo(h) : m.time.daysAgo(Math.floor(h / 24));
}
