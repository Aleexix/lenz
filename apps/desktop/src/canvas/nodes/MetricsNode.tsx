import type { NodeProps } from "@xyflow/react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LimitWindow } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { useUsagePolling, useUsageStore } from "@/stores/usage-store";
import { levelColor } from "../CanvasUsage";
import { METRICS_NODE_WIDTH } from "../layout";
import { PROVIDERS, ProviderLogo } from "../ProviderLogo";
import type { MetricsNodeData, MetricsNodeType } from "../types";
import {
  formatTokens,
  fresh,
  limitPace,
  modelName,
  resetsIn,
  SESSION_SPAN_MS,
  WEEK_SPAN_MS,
} from "../usage-summary";
import { NodeWindow } from "./NodeWindow";

const TONE = "#c792ff";

export function MetricsNode({ id, data, selected }: NodeProps<MetricsNodeType>) {
  const t = useT();
  const removeNodes = useCanvasStore((s) => s.removeNodes);
  return (
    <NodeWindow
      id={id}
      kind="metrics"
      title={t.canvas.metrics.title}
      selected={selected}
      width={METRICS_NODE_WIDTH}
      onClose={() => removeNodes([id])}
      closeLabel={t.canvas.metrics.delete}
    >
      <MetricsBody id={id} data={data} />
    </NodeWindow>
  );
}

/**
 * Lo que la píldora de uso no dice: a qué ritmo vas con el plan, cómo vas contra ayer, en qué
 * horas trabajaron tus agentes, cuánto se reusó de caché y qué modelos usaste.
 */
export function MetricsBody({ id, data }: { id: string; data: MetricsNodeData }) {
  const t = useT();
  const m = t.canvas.metrics;
  const patchData = useCanvasStore((s) => s.patchData);
  const usage = useUsageStore((s) => s.usage);
  const limits = useUsageStore((s) => s.limits);
  const now = useUsageStore((s) => s.now);
  useUsagePolling();

  if (!hasBackend()) return <p className="m-0 p-4 text-[12px] text-ice/45">{m.desktopOnly}</p>;

  const shown = data.provider ? usage.filter((u) => u.provider === data.provider) : usage;
  const sum = (pick: (u: (typeof shown)[number]) => number) =>
    shown.reduce((total, u) => total + pick(u), 0);
  const today = sum((u) => fresh(u.summary.today));
  const soFar = sum((u) => u.summary.yesterdaySoFar);
  const output = sum((u) => u.summary.today.output);
  const cacheRead = sum((u) => u.summary.today.cacheRead);
  const input = sum((u) => u.summary.today.input + u.summary.today.cacheWrite) + cacheRead;
  const hours = (pick: "hourly" | "yesterdayHourly") =>
    Array.from({ length: 24 }, (_, h) => sum((u) => u.summary[pick][h] ?? 0));
  const hourly = hours("hourly");
  const yesterdayHourly = hours("yesterdayHourly");
  const peak = hourly.reduce((best, v, h) => (v > (hourly[best] ?? 0) ? h : best), 0);
  const models = shown
    .flatMap((u) => u.summary.models)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 3);
  const showPlan = data.provider === null || data.provider === "claude";
  const delta = soFar > 0 ? Math.round(((today - soFar) / soFar) * 100) : null;

  return (
    <div className="flex flex-col gap-4 px-3.5 pt-3 pb-4">
      {usage.length > 1 && (
        <div className="nodrag flex flex-wrap gap-1">
          <FilterChip
            on={data.provider === null}
            onClick={() => patchData(id, "metrics", { provider: null })}
          >
            {m.all}
          </FilterChip>
          {usage.map((u) => (
            <FilterChip
              key={u.provider}
              on={data.provider === u.provider}
              onClick={() => patchData(id, "metrics", { provider: u.provider })}
            >
              <ProviderLogo provider={u.provider} size={11} />
              {PROVIDERS[u.provider]?.name ?? u.provider}
            </FilterChip>
          ))}
        </div>
      )}

      {showPlan && (
        <Section label={m.pace}>
          {limits?.connected && (limits.fiveHour || limits.sevenDay) ? (
            <div className="flex flex-col gap-3">
              {limits.fiveHour && (
                <PaceMeter
                  label={m.session}
                  window={limits.fiveHour}
                  span={SESSION_SPAN_MS}
                  now={now}
                />
              )}
              {limits.sevenDay && (
                <PaceMeter label={m.week} window={limits.sevenDay} span={WEEK_SPAN_MS} now={now} />
              )}
            </div>
          ) : (
            <p className="m-0 text-[11px] text-ice/45 leading-relaxed">{m.notConnected}</p>
          )}
        </Section>
      )}

      {shown.length === 0 ? (
        <p className="m-0 text-[12px] text-ice/45">{m.empty}</p>
      ) : (
        <>
          <Section label={m.today}>
            <div className="flex items-baseline gap-2.5">
              <span className="font-semibold text-[28px] tabular-nums leading-none tracking-[-0.03em]">
                {formatTokens(today)}
              </span>
              <span className="text-[11px] text-ice/45">
                {delta === null
                  ? m.noYesterday
                  : delta === 0
                    ? m.sameAsYesterday
                    : m.vsYesterday(delta)}
              </span>
            </div>
            <HourBars
              today={hourly}
              yesterday={yesterdayHourly}
              current={new Date(now).getHours()}
            />
            <div className="flex items-center gap-3 font-mono text-[10px] text-ice/40">
              <span className="flex items-center gap-1.5">
                <i className="size-2 rounded-[2px]" style={{ background: TONE }} />
                {m.today.toLowerCase()}
              </span>
              <span className="flex items-center gap-1.5">
                <i className="size-2 rounded-[2px] border border-ice/30" />
                {m.yesterday}
              </span>
              {today > 0 && (
                <span className="ml-auto">
                  {m.peak} {String(peak).padStart(2, "0")}:00
                </span>
              )}
            </div>
          </Section>

          <div className="grid grid-cols-2 gap-2">
            <Stat
              label={m.cache}
              hint={m.cacheHint}
              value={input > 0 ? `${Math.round((cacheRead / input) * 100)}%` : "—"}
            />
            <Stat label={m.output} hint={m.outputHint} value={formatTokens(output)} />
          </div>

          {models.length > 0 && (
            <Section label={m.models}>
              {models.map((model) => (
                <div key={model.model} className="flex items-center gap-2 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate text-ice/75">
                    {modelName(model.model)}
                  </span>
                  <span className="h-1 w-20 overflow-hidden rounded-full bg-ice/[0.08]">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${today > 0 ? (model.tokens / today) * 100 : 0}%`,
                        background: TONE,
                      }}
                    />
                  </span>
                  <span className="w-9 text-right font-mono text-[10.5px] text-ice/45 tabular-nums">
                    {today > 0 ? `${Math.round((model.tokens / today) * 100)}%` : ""}
                  </span>
                </div>
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <span className="font-mono text-[10px] text-ice/40 uppercase tracking-[0.08em]">{label}</span>
      {children}
    </section>
  );
}

function FilterChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${
        on
          ? "border-[#c792ff]/60 bg-[#c792ff]/10 text-ice"
          : "border-navy-800 bg-transparent text-ice/50 hover:text-ice"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Stat({ label, hint, value }: { label: string; hint: string; value: string }) {
  return (
    <div
      title={hint}
      className="flex flex-col gap-0.5 rounded-lg border border-navy-800 bg-navy-950/60 px-2.5 py-2"
    >
      <span className="font-mono text-[10px] text-ice/40 uppercase tracking-[0.08em]">{label}</span>
      <span className="font-semibold text-[17px] tabular-nums tracking-[-0.02em]">{value}</span>
    </div>
  );
}

type PaceMeterProps = { label: string; window: LimitWindow; span: number; now: number };

/**
 * Barra del plan con una marca de "ritmo parejo": dónde estarías si gastaras igual todo el
 * período. Si la barra pasa la marca, vas más rápido de lo que alcanza. Abajo, la proyección.
 */
function PaceMeter({ label, window, span, now }: PaceMeterProps) {
  const t = useT();
  const m = t.canvas.metrics;
  const used = Math.min(100, Math.max(0, window.usedPercent));
  const even =
    window.resetsAtMs !== null
      ? Math.min(100, Math.max(0, ((now - (window.resetsAtMs - span)) / span) * 100))
      : null;
  const pace = limitPace(window, span, now);
  const fmt = new Intl.DateTimeFormat(t.locale, { hour: "2-digit", minute: "2-digit" });
  const day = new Intl.DateTimeFormat(t.locale, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const text = !pace
    ? m.paceEarly
    : pace.kind === "full"
      ? m.paceFull(window.resetsAtMs !== null ? resetsIn(window.resetsAtMs, now) : "")
      : pace.kind === "hits"
        ? pace.at - now < 24 * 60 * 60 * 1000
          ? m.paceHits(fmt.format(pace.at))
          : m.paceHitsDay(day.format(pace.at).replace(".", ""))
        : m.paceOk(Math.round(pace.percent));
  const tone =
    pace?.kind === "full" ? "text-err" : pace?.kind === "hits" ? "text-warn" : "text-ice/45";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2 text-[11.5px]">
        <span className="text-ice/70">{label}</span>
        <span
          className="ml-auto font-mono tabular-nums"
          style={{ color: levelColor(window.usedPercent) }}
        >
          {Math.round(window.usedPercent)}%
        </span>
      </div>
      <span className="relative h-1.5 rounded-full bg-ice/[0.08]">
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${used}%`, background: levelColor(window.usedPercent) }}
        />
        {even !== null && (
          <span
            aria-hidden
            className="absolute -top-[3px] -bottom-[3px] w-[2px] rounded-full bg-ice/60"
            style={{ left: `calc(${even}% - 1px)` }}
          />
        )}
      </span>
      <span className={`text-[11px] ${tone}`}>{text}</span>
    </div>
  );
}

type HourBarsProps = { today: number[]; yesterday: number[]; current: number };

/** 24 horas: hoy en barras llenas y ayer como contorno detrás, para comparar a simple vista. */
function HourBars({ today, yesterday, current }: HourBarsProps) {
  const max = Math.max(1, ...today, ...yesterday);
  const height = (v: number) => (v > 0 ? `${Math.max(5, (v / max) * 100)}%` : "0%");
  return (
    <div className="flex flex-col gap-1">
      <div className="flex h-14 items-end gap-[2px]">
        {today.map((value, h) => {
          const past = yesterday[h] ?? 0;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: una barra fija por hora del día
              key={h}
              title={`${String(h).padStart(2, "0")}:00 · ${formatTokens(value)} / ${formatTokens(past)}`}
              className="relative h-full flex-1"
            >
              <span
                className="absolute inset-x-0 bottom-0 rounded-t-[2px] border border-ice/20 border-b-0"
                style={{ height: height(past) }}
              />
              <span
                className="absolute inset-x-[1px] bottom-0 rounded-t-[2px]"
                style={{
                  height: value > 0 ? height(value) : "2px",
                  background:
                    h === current
                      ? TONE
                      : value > 0
                        ? "rgba(199,146,255,0.5)"
                        : "rgba(238,243,253,0.08)",
                }}
              />
            </span>
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-[9.5px] text-ice/30">
        <span>0</span>
        <span>6</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  );
}
