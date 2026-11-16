import { useEffect, useState } from "react";
import { agentUsage, hasBackend } from "@/lib/ipc";
import { PROVIDERS, ProviderLogo } from "./ProviderLogo";
import {
  formatTokens,
  fresh,
  modelName,
  type ProviderUsage,
  startOfToday,
  summarizeByProvider,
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
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!hasBackend()) return;
    let alive = true;
    const refresh = () => {
      const t = Date.now();
      agentUsage(Math.min(startOfToday(t), t - WINDOW_MS))
        .then((buckets) => {
          if (!alive) return;
          setUsage(summarizeByProvider(buckets, t));
          setNow(t);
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
  const names = usage.map((u) => PROVIDERS[u.provider]?.name ?? u.provider).join(", ");

  return (
    <div className="group/usage absolute top-3 left-3 z-[6]">
      <button
        type="button"
        aria-label={`Uso de ${names}: ${formatTokens(windowTokens)} tokens en las últimas 5 horas`}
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
      </button>

      {/* Detalle: aparece al pasar el mouse o al enfocar la píldora. */}
      <div className="lenz-scroll pointer-events-none invisible absolute top-[calc(100%+8px)] left-0 max-h-[70vh] w-[270px] translate-y-1 overflow-y-auto rounded-xl border border-electric-400/25 bg-navy-900/95 p-3.5 opacity-0 shadow-[0_18px_44px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-[opacity,translate,visibility] group-focus-within/usage:pointer-events-auto group-focus-within/usage:visible group-focus-within/usage:translate-y-0 group-focus-within/usage:opacity-100 group-hover/usage:pointer-events-auto group-hover/usage:visible group-hover/usage:translate-y-0 group-hover/usage:opacity-100 motion-reduce:transition-none">
        {usage.map((u, i) => (
          <ProviderSection key={u.provider} usage={u} now={now} first={i === 0} />
        ))}
        <p className="m-0 mt-3 font-mono text-[10px] text-ice/35 leading-relaxed">
          De los registros locales de cada agente
        </p>
      </div>
    </div>
  );
}

function ProviderSection({
  usage,
  now,
  first,
}: {
  usage: ProviderUsage;
  now: number;
  first: boolean;
}) {
  const { provider, summary } = usage;
  const top = summary.models[0]?.tokens ?? 1;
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

      <Stat label="Últimas 5 horas" value={fresh(summary.window)} />
      <Breakdown
        rows={[
          ["Entrada", summary.window.input],
          ["Salida", summary.window.output],
          ["Caché escrita", summary.window.cacheWrite],
          ["Caché leída", summary.window.cacheRead],
        ]}
      />
      <div className="mt-2.5">
        <Stat label="Hoy" value={fresh(summary.today)} />
      </div>
      {summary.models.length > 0 && (
        <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
          {summary.models.map(({ model, tokens }) => (
            <li key={model} className="flex flex-col gap-1">
              <span className="flex justify-between font-mono text-[10.5px] text-ice/55">
                <span>{modelName(model)}</span>
                <span>{formatTokens(tokens)}</span>
              </span>
              <span className="h-1 overflow-hidden rounded bg-ice/10">
                <i
                  className="block h-full rounded opacity-70"
                  style={{
                    width: `${Math.max(4, (tokens / top) * 100)}%`,
                    background: PROVIDERS[provider]?.color ?? "var(--color-electric-400)",
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-[12px] text-ice/55">{label}</span>
      <span className="font-semibold text-[15px] text-ice tabular-nums">
        {formatTokens(value)} <span className="font-normal text-[11px] text-ice/40">tokens</span>
      </span>
    </div>
  );
}

function Breakdown({ rows }: { rows: [string, number][] }) {
  return (
    <dl className="m-0 mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[10.5px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between">
          <dt className="text-ice/40">{label}</dt>
          <dd className="m-0 text-ice/65 tabular-nums">{formatTokens(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
