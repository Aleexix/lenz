import { useEffect, useState } from "react";
import { useT } from "@/i18n/i18n";
import {
  agentUsage,
  type ClaudeLimits,
  claudeLimits,
  hasBackend,
  type LimitWindow,
  setClaudeStatusline,
} from "@/lib/ipc";
import { PROVIDERS, ProviderLogo } from "./ProviderLogo";
import {
  formatTokens,
  fresh,
  modelName,
  type ProviderUsage,
  resetsIn,
  startOfToday,
  summarizeByProvider,
  type Tokens,
  timeAgo,
  WINDOW_MS,
} from "./usage-summary";

/** Cada cuánto se vuelve a preguntar al daemon (lee los registros de forma incremental). */
const REFRESH_MS = 60 * 1000;

/**
 * Uso de los agentes en una esquina del lienzo: una píldora discreta con el logo de cada
 * agente usado, el último modelo y los tokens de las últimas 5 horas. Al pasar el mouse
 * (o con el teclado) muestra el detalle por agente.
 */
export function CanvasUsage() {
  const t = useT();
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [limits, setLimits] = useState<ClaudeLimits | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!hasBackend()) return;
    let alive = true;
    const refresh = () => {
      const at = Date.now();
      claudeLimits()
        .then((l) => alive && setLimits(l))
        .catch(() => alive && setLimits(null));
      agentUsage(Math.min(startOfToday(at), at - WINDOW_MS))
        .then((buckets) => {
          if (!alive) return;
          setUsage(summarizeByProvider(buckets, at));
          setNow(at);
        })
        .catch(() => alive && setUsage([]));
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  // Sin daemon o sin ningún uso registrado, no se muestra nada.
  const latest = usage[0];
  if (!latest?.summary.lastModel) return null;
  const windowTokens = usage.reduce((sum, u) => sum + fresh(u.summary.window), 0);
  const sessionPercent = limits?.connected ? limits.fiveHour?.usedPercent : undefined;
  const names = usage.map((u) => PROVIDERS[u.provider]?.name ?? u.provider).join(", ");

  return (
    <div className="group/usage absolute top-3 left-3 z-[6]">
      <button
        type="button"
        aria-label={t.canvas.usage.pillLabel(names, formatTokens(windowTokens))}
        className="flex items-center gap-2 rounded-full border border-electric-400/15 bg-navy-950/70 py-1 pr-3 pl-1.5 font-mono text-[11px] text-ice/45 backdrop-blur-sm transition-colors hover:border-electric-400/35 hover:text-ice/75 focus-visible:outline-2 focus-visible:outline-electric-400"
      >
        {/* Un logo por agente usado, superpuestos como avatares. */}
        <span className="flex items-center">
          {usage.map((u, i) => (
            <span
              key={u.provider}
              className={`grid size-[22px] place-items-center rounded-full border border-navy-950 bg-navy-900 ${i > 0 ? "-ml-1.5" : ""}`}
              style={{ zIndex: usage.length - i }}
            >
              <ProviderLogo provider={u.provider} size={12} />
            </span>
          ))}
        </span>
        <span className="text-ice/70">{modelName(latest.summary.lastModel)}</span>
        <span aria-hidden className="text-ice/20">
          ·
        </span>
        <span>{formatTokens(windowTokens)}</span>
        <span className="text-ice/30">5 h</span>
        {sessionPercent !== undefined && (
          <>
            <span aria-hidden className="text-ice/20">
              ·
            </span>
            <span style={{ color: levelColor(sessionPercent) }}>{Math.round(sessionPercent)}%</span>
          </>
        )}
      </button>

      {/* Detalle: aparece al pasar el mouse o al enfocar la píldora. */}
      <div className="lenz-scroll pointer-events-none invisible absolute top-[calc(100%+8px)] left-0 max-h-[70vh] w-[270px] translate-y-1 overflow-y-auto rounded-xl border border-electric-400/25 bg-navy-900/95 p-3.5 opacity-0 shadow-[0_18px_44px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-[opacity,translate,visibility] group-focus-within/usage:pointer-events-auto group-focus-within/usage:visible group-focus-within/usage:translate-y-0 group-focus-within/usage:opacity-100 group-hover/usage:pointer-events-auto group-hover/usage:visible group-hover/usage:translate-y-0 group-hover/usage:opacity-100 motion-reduce:transition-none">
        {usage.map((u, i) => (
          <ProviderSection
            key={u.provider}
            usage={u}
            now={now}
            first={i === 0}
            limits={u.provider === "claude" ? limits : null}
            onLimits={setLimits}
          />
        ))}
        <p className="m-0 mt-3 font-mono text-[10px] text-ice/35 leading-relaxed">
          {t.canvas.usage.source}
        </p>
      </div>
    </div>
  );
}

function ProviderSection({
  usage,
  now,
  first,
  limits,
  onLimits,
}: {
  usage: ProviderUsage;
  now: number;
  first: boolean;
  limits: ClaudeLimits | null;
  onLimits: (limits: ClaudeLimits) => void;
}) {
  const t = useT();
  const { provider, summary } = usage;
  const [open, setOpen] = useState(false);
  return (
    <section className={first ? "" : "mt-3 border-electric-400/15 border-t pt-3"}>
      <div className="mb-2.5 flex items-center gap-2">
        <ProviderLogo provider={provider} size={14} />
        <span className="font-semibold text-[13px] text-ice">
          {PROVIDERS[provider]?.name ?? provider}
        </span>
        {summary.lastMs && (
          <span className="ml-auto font-mono text-[10px] text-ice/35">
            {timeAgo(summary.lastMs, now)}
          </span>
        )}
      </div>

      {limits && <PlanLimits limits={limits} now={now} onChange={onLimits} />}

      {/* Tokens: recogido por defecto para que el panel no crezca. */}
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md border-0 bg-transparent px-0 py-1 text-left text-[12px] text-ice/55 hover:text-ice"
        onClick={() => setOpen((v) => !v)}
      >
        {t.canvas.usage.tokenUsage}
        <span className="ml-auto font-mono text-[10.5px] text-ice/40">
          {formatTokens(fresh(summary.window))} · 5 h
        </span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          aria-hidden="true"
          className={`flex-none transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-3 rounded-lg bg-ice/[0.035] p-3">
          <TokenWindow tokens={summary.window} />
          <div className="flex items-baseline justify-between border-electric-400/10 border-t pt-2.5">
            <span className="text-[12px] text-ice/55">{t.canvas.usage.today}</span>
            <span className="font-mono text-[12px] text-ice/80 tabular-nums">
              {formatTokens(fresh(summary.today))} {t.canvas.usage.tokens}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

/** Partes del total, cada una con su color en la barra y en la lista. */
const PARTS = [
  { key: "input", color: "var(--color-electric-400)" },
  { key: "output", color: "var(--color-ok)" },
  { key: "cacheWrite", color: "var(--color-warn)" },
] as const;

/**
 * Tokens de las últimas 5 horas: el total, una barra con su composición y la lista alineada.
 * La caché leída va aparte: es mucho más grande y casi no cuesta, así que no entra en el total.
 */
function TokenWindow({ tokens }: { tokens: Tokens }) {
  const t = useT();
  const total = fresh(tokens) || 1;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] text-ice/55">{t.canvas.usage.last5h}</span>
        <span className="font-semibold text-[16px] text-ice tabular-nums">
          {formatTokens(fresh(tokens))}
          <span className="ml-1 font-normal text-[11px] text-ice/40">{t.canvas.usage.tokens}</span>
        </span>
      </div>
      <span className="flex h-1.5 gap-px overflow-hidden rounded-full bg-ice/10">
        {PARTS.map(({ key, color }) => (
          <i
            key={key}
            className="block h-full"
            style={{ width: `${(tokens[key] / total) * 100}%`, background: color }}
          />
        ))}
      </span>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-[11px]">
        {PARTS.map(({ key, color }) => (
          <li key={key} className="flex items-center gap-2">
            <span className="size-1.5 flex-none rounded-full" style={{ background: color }} />
            <span className="text-ice/55">{t.canvas.usage.parts[key]}</span>
            <span className="ml-auto text-ice/80 tabular-nums">{formatTokens(tokens[key])}</span>
            <span className="w-9 text-right text-ice/35 tabular-nums">
              {Math.round((tokens[key] / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
      <p className="m-0 font-mono text-[10.5px] text-ice/35">
        {t.canvas.usage.cacheRead(formatTokens(tokens.cacheRead))}
      </p>
    </div>
  );
}

/** Color según cuánto del límite se usó: azul, ámbar desde 75 %, rojo desde 90 %. */
function levelColor(percent: number) {
  if (percent >= 90) return "var(--color-err)";
  if (percent >= 75) return "var(--color-warn)";
  return "var(--color-electric-400)";
}

type PlanLimitsProps = {
  limits: ClaudeLimits;
  now: number;
  onChange: (limits: ClaudeLimits) => void;
};

/**
 * % usado del plan de Claude y cuándo se reinicia, de la línea de estado de Claude Code.
 * Si no está conectada, ofrece conectarla (edita ~/.claude/settings.json solo con este clic).
 */
function PlanLimits({ limits, now, onChange }: PlanLimitsProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (enabled: boolean) => {
    setBusy(true);
    setError(null);
    setClaudeStatusline(enabled)
      .then(onChange)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false));
  };

  if (limits.conflict) {
    return (
      <p className="m-0 mb-3 rounded-lg bg-ice/[0.04] p-2.5 text-[11.5px] text-ice/55 leading-relaxed">
        {t.canvas.usage.conflict}
      </p>
    );
  }

  if (!limits.connected) {
    return (
      <div className="mb-3 flex flex-col gap-2 rounded-lg border border-electric-400/20 bg-electric-400/[0.06] p-2.5">
        <p className="m-0 text-[11.5px] text-ice/70 leading-relaxed">
          {t.canvas.usage.connectPitch}
        </p>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg border-0 bg-electric-600 px-2.5 py-1.5 font-semibold text-[12px] text-white hover:bg-electric-400 disabled:opacity-50"
          onClick={() => toggle(true)}
        >
          {busy ? t.canvas.usage.connecting : t.canvas.usage.connect}
        </button>
        <p className="m-0 font-mono text-[10px] text-ice/35 leading-relaxed">
          {t.canvas.usage.connectNote}
        </p>
        {error && <p className="m-0 text-[11px] text-err">{error}</p>}
      </div>
    );
  }

  const hasData = limits.fiveHour || limits.sevenDay;
  return (
    <div className="mb-3 flex flex-col gap-2.5">
      {hasData ? (
        <>
          {limits.fiveHour && (
            <Meter label={t.canvas.usage.session} window={limits.fiveHour} now={now} />
          )}
          {limits.sevenDay && (
            <Meter label={t.canvas.usage.week} window={limits.sevenDay} now={now} />
          )}
        </>
      ) : (
        <p className="m-0 text-[11.5px] text-ice/55 leading-relaxed">{t.canvas.usage.waiting}</p>
      )}
      <div className="flex items-center gap-2 font-mono text-[10px] text-ice/35">
        {limits.updatedMs && <span>{t.canvas.usage.updated(timeAgo(limits.updatedMs, now))}</span>}
        <button
          type="button"
          disabled={busy}
          className="ml-auto border-0 bg-transparent p-0 font-mono text-[10px] text-ice/35 underline-offset-2 hover:text-ice/70 hover:underline"
          onClick={() => toggle(false)}
        >
          {t.canvas.usage.disconnect}
        </button>
      </div>
      {error && <p className="m-0 text-[11px] text-err">{error}</p>}
    </div>
  );
}

function Meter({ label, window, now }: { label: string; window: LimitWindow; now: number }) {
  const t = useT();
  const percent = Math.min(100, Math.max(0, window.usedPercent));
  const color = levelColor(percent);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] text-ice/55">{label}</span>
        <span className="font-semibold text-[15px] tabular-nums" style={{ color }}>
          {Math.round(percent)}%
        </span>
      </div>
      <span className="h-1.5 overflow-hidden rounded-full bg-ice/10">
        <i
          className="block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${percent}%`, background: color }}
        />
      </span>
      <span className="font-mono text-[10px] text-ice/40">
        {window.resetsAtMs
          ? t.canvas.usage.resets(resetsIn(window.resetsAtMs, now))
          : t.canvas.usage.wasReset}
      </span>
    </div>
  );
}
