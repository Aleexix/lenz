import type { NodeProps } from "@xyflow/react";
import { type ReactNode, useState } from "react";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LimitWindow } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useUsagePolling, useUsageStore } from "@/stores/usage-store";
import { levelColor } from "../CanvasUsage";
import { METRICS_NODE_WIDTH } from "../layout";
import { PROVIDERS, ProviderLogo } from "../ProviderLogo";
import { type CostParts, costTotal, formatUsd } from "../pricing";
import type { MetricsNodeData, MetricsNodeType } from "../types";
import {
  formatTokens,
  fresh,
  limitPace,
  modelName,
  resetsIn,
  SESSION_SPAN_MS,
  timeAgo,
  WEEK_SPAN_MS,
} from "../usage-summary";
import { useTerminalIdentity } from "../use-terminal-identity";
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
 * horas trabajaron tus agentes, cuánto gastó cada sesión (con su nombre), cuánto se reusó de
 * caché, cuántas respuestas dieron y qué modelos usaste.
 */
export function MetricsBody({ id, data }: { id: string; data: MetricsNodeData }) {
  const t = useT();
  const m = t.canvas.metrics;
  const patchData = useCanvasStore((s) => s.patchData);
  const usage = useUsageStore((s) => s.usage);
  const limits = useUsageStore((s) => s.limits);
  const now = useUsageStore((s) => s.now);
  useUsagePolling();

  if (!hasBackend()) return <p className="m-0 p-4 text-small text-ice/60">{m.desktopOnly}</p>;

  const shown = data.provider ? usage.filter((u) => u.provider === data.provider) : usage;
  const sum = (pick: (u: (typeof shown)[number]) => number) =>
    shown.reduce((total, u) => total + pick(u), 0);
  const today = sum((u) => fresh(u.summary.today));
  const soFar = sum((u) => u.summary.yesterdaySoFar);
  const output = sum((u) => u.summary.today.output);
  const responses = sum((u) => u.summary.responsesToday);
  const parts: CostParts = {
    input: sum((u) => u.summary.costToday.input),
    output: sum((u) => u.summary.costToday.output),
    cacheWrite: sum((u) => u.summary.costToday.cacheWrite),
    cacheRead: sum((u) => u.summary.costToday.cacheRead),
  };
  const cost = costTotal(parts);
  const costSoFar = sum((u) => u.summary.costYesterdaySoFar);
  const costDelta = costSoFar > 0 ? Math.round(((cost - costSoFar) / costSoFar) * 100) : null;
  const saved = sum((u) => u.summary.savedToday);
  const unpriced = sum((u) => u.summary.unpricedToday);
  const modelCosts = shown
    .flatMap((u) => u.summary.modelCosts)
    .sort((a, b) => b.cost - a.cost)
    .slice(0, 4);
  const toolTotals = new Map<string, number>();
  for (const u of shown) {
    for (const tool of u.summary.tools) {
      toolTotals.set(tool.name, (toolTotals.get(tool.name) ?? 0) + tool.count);
    }
  }
  const tools = [...toolTotals.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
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
    <div className="flex flex-col gap-4 px-4 pt-3 pb-4">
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

      {shown.length === 0 ? (
        <>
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
                    <PaceMeter
                      label={m.week}
                      window={limits.sevenDay}
                      span={WEEK_SPAN_MS}
                      now={now}
                    />
                  )}
                </div>
              ) : (
                <p className="m-0 text-caption text-ice/60 leading-relaxed">{m.notConnected}</p>
              )}
            </Section>
          )}
          <p className="m-0 text-small text-ice/60">{m.empty}</p>
        </>
      ) : (
        <>
          {/* Ancho antes que largo: tres columnas arriba (hoy, costo, plan y modelos) y abajo
          las sesiones al lado de las herramientas. */}
          <div className="grid grid-cols-3 gap-5">
            <div className="flex min-w-0 flex-col gap-4">
              <Section label={m.today}>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-semibold text-[28px] tabular-nums leading-none tracking-[-0.03em]">
                    {formatTokens(today)}
                  </span>
                  <span className="text-caption text-ice/60">
                    {delta === null
                      ? m.noYesterday
                      : delta === 0
                        ? m.sameAsYesterday
                        : m.vsYesterday(delta)}
                  </span>
                </div>
                {cost > 0 && (
                  <div className="flex items-baseline gap-2.5" title={m.note}>
                    <span className="font-semibold text-[#4fd1a1] text-[17px] tabular-nums tracking-[-0.02em]">
                      {m.cost(formatUsd(cost))}
                    </span>
                    {costDelta !== null && costDelta !== 0 && (
                      <span className="text-caption text-ice/60">
                        {m.costVsYesterday(costDelta)}
                      </span>
                    )}
                  </div>
                )}
                <HourBars
                  today={hourly}
                  yesterday={yesterdayHourly}
                  current={new Date(now).getHours()}
                />
                <div className="flex items-center gap-3 text-micro text-ice/60">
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
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              {cost > 0 && <CostBreakdown parts={parts} saved={saved} />}
              <div className="grid grid-cols-2 gap-2">
                <Stat
                  label={m.cache}
                  hint={m.cacheHint}
                  value={input > 0 ? `${Math.round((cacheRead / input) * 100)}%` : "—"}
                />
                <Stat label={m.output} hint={m.outputHint} value={formatTokens(output)} />
                <Stat
                  label={m.responses}
                  hint={m.responsesHint}
                  value={responses > 0 ? String(responses) : "—"}
                />
                <Stat
                  label={m.perResponse}
                  hint={m.perResponseHint}
                  value={responses > 0 ? formatTokens(Math.round(today / responses)) : "—"}
                />
                {cost > 0 && responses > 0 && (
                  <Stat
                    label={m.perResponseCost}
                    hint={m.perResponseCostHint}
                    value={formatUsd(cost / responses)}
                  />
                )}
                {saved > 0 && (
                  <Stat
                    label={m.savedLabel}
                    hint={m.saved(formatUsd(saved))}
                    value={`−${formatUsd(saved)}`}
                  />
                )}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-4">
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
                        <PaceMeter
                          label={m.week}
                          window={limits.sevenDay}
                          span={WEEK_SPAN_MS}
                          now={now}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="m-0 text-caption text-ice/60 leading-relaxed">{m.notConnected}</p>
                  )}
                </Section>
              )}
              {models.length > 0 && (
                <Section label={m.models}>
                  {models.map((model) => (
                    <div key={model.model} className="flex items-center gap-2 text-caption">
                      <span className="min-w-0 flex-1 truncate text-ice/70">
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
                      <span className="w-9 text-right font-mono text-caption text-ice/60 tabular-nums">
                        {today > 0 ? `${Math.round((model.tokens / today) * 100)}%` : ""}
                      </span>
                      <span className="w-14 text-right font-mono text-caption text-[#4fd1a1]/80 tabular-nums">
                        {formatUsd(modelCosts.find((c) => c.model === model.model)?.cost ?? 0)}
                      </span>
                    </div>
                  ))}
                </Section>
              )}
            </div>
          </div>

          <div className="grid grid-cols-[3fr_2fr] gap-5 border-navy-800 border-t pt-4">
            <BySession provider={data.provider} total={today} now={now} />
            {tools.length > 0 ? <ToolList tools={tools} /> : <span />}
          </div>

          {(cost > 0 || unpriced > 0) && (
            <p className="m-0 text-micro text-ice/40 leading-relaxed">
              {m.note}
              {unpriced > 0 && ` ${m.unpriced(formatTokens(unpriced))}`}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <span className="text-micro text-ice/60 uppercase tracking-[0.08em]">{label}</span>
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
      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-caption ${
        on
          ? "border-[#c792ff]/60 bg-[#c792ff]/10 text-ice"
          : "border-navy-800 bg-transparent text-ice/60 hover:text-ice"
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
      <span className="text-micro text-ice/60 uppercase tracking-[0.08em]">{label}</span>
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
    pace?.kind === "full" ? "text-err" : pace?.kind === "hits" ? "text-warn" : "text-ice/60";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2 text-caption">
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
      <span className={`text-caption ${tone}`}>{text}</span>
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
      <div className="flex justify-between font-mono text-micro text-ice/60">
        <span>0</span>
        <span>6</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  );
}

/** Cuántas sesiones se ven antes de "Ver todas". */
const SESSIONS_SHOWN = 5;

/**
 * Cuánto gastó hoy cada sesión (terminal), con el nombre que se ve en su pestaña o nodo, p. ej.
 * el de `claude --name api`. Las conversaciones de hoy que ya no están en ninguna terminal se
 * juntan en una línea.
 */
function BySession({
  provider,
  total,
  now,
}: {
  provider: string | null;
  total: number;
  now: number;
}) {
  const m = useT().canvas.metrics;
  const byConversation = useUsageStore((s) => s.byConversation);
  const sessions = useSessionsStore((s) => s.sessions);
  const [all, setAll] = useState(false);

  const owner = new Map(
    sessions.flatMap((s) => (s.conversation ? [[s.conversation, s] as const] : [])),
  );
  const rows: { sessionId: string; title: string; usage: (typeof byConversation)[string] }[] = [];
  let other = 0;
  let otherCount = 0;
  for (const [conversation, usage] of Object.entries(byConversation)) {
    if (provider && usage.provider !== provider) continue;
    const session = owner.get(conversation);
    if (session) rows.push({ sessionId: session.id, title: session.title, usage });
    else {
      other += usage.today;
      otherCount += 1;
    }
  }
  rows.sort((a, b) => b.usage.today - a.usage.today);
  const max = Math.max(1, ...rows.map((r) => r.usage.today), other);
  const shown = all ? rows : rows.slice(0, SESSIONS_SHOWN);

  return (
    <Section label={m.bySession}>
      {rows.length === 0 && other === 0 ? (
        <p className="m-0 text-caption text-ice/60 leading-relaxed">{m.bySessionEmpty}</p>
      ) : (
        <div className="flex flex-col gap-1">
          {shown.map((row) => (
            <SessionRow
              key={row.sessionId}
              sessionId={row.sessionId}
              title={row.title}
              tokens={row.usage.today}
              cost={row.usage.cost}
              detail={[
                m.sessionDetail(
                  modelName(row.usage.model),
                  timeAgo(row.usage.lastMs, now),
                  row.usage.responses,
                ),
                row.usage.topTool && m.topTool(row.usage.topTool.name, row.usage.topTool.count),
              ]
                .filter(Boolean)
                .join(" · ")}
              share={total > 0 ? row.usage.today / total : 0}
              width={row.usage.today / max}
            />
          ))}
          {rows.length > SESSIONS_SHOWN && (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="nodrag self-start cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-caption text-[#c792ff] hover:underline"
            >
              {all ? m.showLess : m.showAll(rows.length)}
            </button>
          )}
          {other > 0 && (
            <div
              title={m.otherHint}
              className="flex items-center gap-2 px-1 pt-1 text-caption text-ice/60"
            >
              <span className="min-w-0 flex-1 truncate">{m.otherConversations(otherCount)}</span>
              <span className="font-mono tabular-nums">{formatTokens(other)}</span>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function SessionRow({
  sessionId,
  title,
  tokens,
  cost,
  detail,
  share,
  width,
}: {
  sessionId: string;
  title: string;
  tokens: number;
  cost: number;
  detail: string;
  share: number;
  width: number;
}) {
  const m = useT().canvas.metrics;
  const identity = useTerminalIdentity(sessionId, title);
  const onCanvas = useCanvasStore((s) => s.nodes.some((n) => n.id === sessionId));
  const reveal = useCanvasStore((s) => s.reveal);
  const body = (
    <>
      <span className="flex w-full min-w-0 items-center gap-2">
        {identity.provider && <ProviderLogo provider={identity.provider} size={12} />}
        <span className="min-w-0 flex-1 truncate text-body text-ice/85">{identity.title}</span>
        <span className="font-mono text-caption text-ice/70 tabular-nums">
          {formatTokens(tokens)}
        </span>
        {cost > 0 && (
          <span className="font-mono text-caption text-[#4fd1a1]/80 tabular-nums">
            {formatUsd(cost)}
          </span>
        )}
        <span className="w-8 text-right font-mono text-caption text-ice/50 tabular-nums">
          {Math.round(share * 100)}%
        </span>
      </span>
      <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-ice/[0.07]">
        <span
          className="block h-full rounded-full"
          style={{ width: `${width * 100}%`, background: TONE }}
        />
      </span>
      <span className="truncate text-micro text-ice/50">{detail}</span>
    </>
  );
  const base = "flex w-full flex-col gap-1 rounded px-1 py-1 text-left";
  return onCanvas ? (
    <button
      type="button"
      title={m.goTo(identity.title)}
      onClick={() => reveal(sessionId)}
      className={`nodrag ${base} cursor-pointer border-0 bg-transparent hover:bg-ice/[0.05] focus-visible:outline-2 focus-visible:outline-[#c792ff]`}
    >
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  );
}

/** Colores de cada parte del costo (se distinguen también por su nombre en la leyenda). */
const PART_COLOR: Record<keyof CostParts, string> = {
  input: "#5b9bff",
  output: "#c792ff",
  cacheWrite: "#f5b94a",
  cacheRead: "#4fd1a1",
};
const PART_ORDER: (keyof CostParts)[] = ["output", "input", "cacheWrite", "cacheRead"];

/**
 * En qué se va el costo de hoy: salida, entrada nueva, caché escrita y caché leída, en una
 * barra apilada con su leyenda. Abajo, lo que más pesa y lo que ahorró la caché.
 */
function CostBreakdown({ parts, saved }: { parts: CostParts; saved: number }) {
  const m = useT().canvas.metrics;
  const total = costTotal(parts);
  const biggest = PART_ORDER.reduce((a, b) => (parts[b] > parts[a] ? b : a));
  const pct = (v: number) => Math.round((v / total) * 100);
  return (
    <Section label={m.whereTitle}>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-ice/[0.07]">
        {PART_ORDER.map((part) =>
          parts[part] > 0 ? (
            <span
              key={part}
              title={`${m.parts[part]} · ${formatUsd(parts[part])}`}
              className="h-full"
              style={{ width: `${(parts[part] / total) * 100}%`, background: PART_COLOR[part] }}
            />
          ) : null,
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {PART_ORDER.map((part) => (
          <div
            key={part}
            title={m.partsHint[part]}
            className="flex min-w-0 items-center gap-1.5 text-caption"
          >
            <i
              className="size-2 flex-none rounded-[2px]"
              style={{ background: PART_COLOR[part] }}
            />
            <span className="min-w-0 flex-1 truncate text-ice/70">{m.parts[part]}</span>
            <span className="font-mono text-ice/60 tabular-nums">{pct(parts[part])}%</span>
          </div>
        ))}
      </div>
      <p className="m-0 text-caption text-ice/70">
        {m.biggest(m.parts[biggest].toLowerCase(), pct(parts[biggest]))}
      </p>
      {saved > 0 && (
        <p className="m-0 font-medium text-[#4fd1a1] text-caption">{m.saved(formatUsd(saved))}</p>
      )}
    </Section>
  );
}

/** Las herramientas que más llamaron los agentes hoy (Bash, Edit, Read…), con barras. */
function ToolList({ tools }: { tools: { name: string; count: number }[] }) {
  const m = useT().canvas.metrics;
  const max = Math.max(1, ...tools.map((t) => t.count));
  return (
    <Section label={m.tools}>
      <div className="flex flex-col gap-1" title={m.toolsHint}>
        {tools.map((tool) => (
          <div key={tool.name} className="flex items-center gap-2 text-caption">
            <span className="w-24 min-w-0 truncate font-mono text-ice/75">{tool.name}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ice/[0.07]">
              <span
                className="block h-full rounded-full"
                style={{ width: `${(tool.count / max) * 100}%`, background: TONE }}
              />
            </span>
            <span className="w-8 text-right font-mono text-ice/60 tabular-nums">{tool.count}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}
