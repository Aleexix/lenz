import { t } from "@/i18n/i18n";
import type { UsageBucket } from "@/lib/ipc";

export type Tokens = { input: number; output: number; cacheWrite: number; cacheRead: number };

export type UsageSummary = {
  /** Últimas 5 horas (la ventana de límites de Claude), por horas completas. */
  window: Tokens;
  today: Tokens;
  /** Tokens de hoy por modelo, de mayor a menor. */
  models: { model: string; tokens: number }[];
  lastModel: string | null;
  lastMs: number | null;
};

const HOUR_MS = 60 * 60 * 1000;
export const WINDOW_MS = 5 * HOUR_MS;

const zero = (): Tokens => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });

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

  for (const b of buckets) {
    if (b.lastMs >= midnight) {
      add(today, b);
      byModel.set(b.model, (byModel.get(b.model) ?? 0) + b.input + b.output + b.cacheWrite);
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
  };
}

export type ProviderUsage = { provider: string; summary: UsageSummary };

/** Un resumen por agente, del usado más recientemente al menos. */
export function summarizeByProvider(buckets: UsageBucket[], now = Date.now()): ProviderUsage[] {
  const groups = new Map<string, UsageBucket[]>();
  for (const b of buckets) groups.set(b.provider, [...(groups.get(b.provider) ?? []), b]);
  return [...groups.entries()]
    .map(([provider, list]) => ({ provider, summary: summarize(list, now) }))
    .sort((a, b) => (b.summary.lastMs ?? 0) - (a.summary.lastMs ?? 0));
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
