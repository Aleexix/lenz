import { describe, expect, it } from "vitest";
import type { UsageBucket } from "@/lib/ipc";
import {
  accountOf,
  claudeAccounts,
  formatTokens,
  fresh,
  limitPace,
  modelName,
  SESSION_SPAN_MS,
  summarize,
  summarizeByProvider,
  usageByConversation,
} from "./usage-summary";

const HOUR = 60 * 60 * 1000;
const bucket = (hourMs: number, model: string, tokens: number): UsageBucket => ({
  provider: "claude",
  model,
  hourMs,
  lastMs: hourMs + 10 * 60 * 1000,
  input: tokens,
  output: 0,
  cacheWrite: 0,
  cacheRead: 1000,
});

describe("resumen de uso", () => {
  it("suma la ventana de 5 horas y separa por modelo", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const s = summarize(
      [
        bucket(hour, "claude-opus-5-5", 100),
        bucket(hour - 4 * HOUR, "claude-sonnet-5-5", 50),
        bucket(hour - 6 * HOUR, "claude-opus-5-5", 999),
      ],
      now,
    );
    expect(fresh(s.window)).toBe(150);
    expect(s.window.cacheRead).toBe(2000);
    expect(s.lastModel).toBe("claude-opus-5-5");
    expect(s.models[0]).toEqual({ model: "claude-opus-5-5", tokens: 1099 });
  });

  it("nombra modelos y formatea tokens", () => {
    expect(modelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelName("claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
    expect(modelName("claude-3-5-sonnet-20241022")).toBe("Sonnet 3.5");
    expect(modelName("gpt-5")).toBe("GPT-5");
    expect(modelName("gpt-5-codex")).toBe("GPT-5 Codex");
    expect(modelName("otro-modelo")).toBe("otro-modelo");
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_300)).toBe("12 k");
    expect(formatTokens(4_200_000)).toBe("4.2 M");
  });

  it("separa por agente, el más reciente primero", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const codex = { ...bucket(hour, "gpt-5-codex", 10), provider: "codex", lastMs: now };
    const list = summarizeByProvider([bucket(hour, "claude-opus-5-5", 100), codex], now);
    expect(list.map((u) => u.provider)).toEqual(["codex", "claude"]);
    expect(
      fresh(list[1]?.summary.window ?? { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 }),
    ).toBe(100);
  });

  it("separa las cuentas de Claude Code", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const work = { ...bucket(hour, "claude-opus-5-5", 30), account: "c:/u/.claude-trabajo" };
    const main = { ...bucket(hour, "claude-opus-5-5", 70), account: "c:/u/.claude" };
    const list = summarizeByProvider([work, main], now);
    expect(list.map((u) => u.key).sort()).toEqual([
      "claude:c:/u/.claude",
      "claude:c:/u/.claude-trabajo",
    ]);
    expect(list.every((u) => u.provider === "claude")).toBe(true);
    const accounts = claudeAccounts({
      connected: true,
      conflict: false,
      updatedMs: null,
      fiveHour: null,
      sevenDay: null,
    });
    expect(accounts).toHaveLength(1);
    expect(accountOf(accounts, "cualquiera")).toBe(accounts[0]);
  });

  it("compara con ayer a la misma hora", () => {
    const now = new Date(2026, 10, 15, 12, 30).getTime();
    const hour = now - (now % HOUR);
    const s = summarize(
      [
        bucket(hour, "m", 300),
        bucket(hour - 24 * HOUR, "m", 100),
        bucket(hour - 20 * HOUR, "m", 50),
      ],
      now,
    );
    expect(s.hourly[12]).toBe(300);
    expect(s.yesterdayHourly[12]).toBe(100);
    expect(s.yesterdayHourly[16]).toBe(50);
    // Ayer a las 16 h todavía no "pasó" a esta hora.
    expect(s.yesterdaySoFar).toBe(100);
  });

  it("proyecta el ritmo del plan", () => {
    const now = 10 * HOUR;
    // Pasó 1 h de 5 y va en 40 %: a ese ritmo llega al 100 % en 1,5 h más.
    const hits = limitPace({ usedPercent: 40, resetsAtMs: now + 4 * HOUR }, SESSION_SPAN_MS, now);
    expect(hits).toEqual({ kind: "hits", at: now + 1.5 * HOUR });
    // Pasaron 4 h y va en 40 %: terminaría en 50 %.
    const ok = limitPace({ usedPercent: 40, resetsAtMs: now + HOUR }, SESSION_SPAN_MS, now);
    expect(ok?.kind === "ok" && Math.round(ok.percent)).toBe(50);
    expect(limitPace({ usedPercent: 100, resetsAtMs: now + HOUR }, SESSION_SPAN_MS, now)).toEqual({
      kind: "full",
    });
    // Recién empezada la ventana no se proyecta.
    expect(
      limitPace({ usedPercent: 5, resetsAtMs: now + 5 * HOUR - 60_000 }, SESSION_SPAN_MS, now),
    ).toBeNull();
  });
});

describe("uso por conversación", () => {
  it("suma lo de hoy de cada conversación, con su modelo principal y sin las de Codex", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const result = usageByConversation(
      [
        { ...bucket(hour, "claude-opus-5-5", 100), conversation: "a", responses: 3 },
        { ...bucket(hour - 2 * HOUR, "claude-sonnet-5-5", 30), conversation: "a", responses: 1 },
        // Ayer: no cuenta.
        { ...bucket(hour - 30 * HOUR, "claude-opus-5-5", 500), conversation: "a", responses: 9 },
        { ...bucket(hour, "claude-opus-5-5", 7), conversation: "b", responses: 1 },
        { ...bucket(hour, "gpt-5-codex", 999), provider: "codex", conversation: null },
      ],
      now,
    );
    expect(Object.keys(result).sort()).toEqual(["a", "b"]);
    expect(result.a).toMatchObject({ today: 130, responses: 4, model: "claude-opus-5-5" });
    expect(result.a?.lastMs).toBe(hour + 10 * 60 * 1000);
    expect(result.b).toMatchObject({ today: 7, responses: 1 });
  });

  it("cuenta las respuestas de hoy en el resumen", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const s = summarize(
      [
        { ...bucket(hour, "claude-opus-5-5", 10), responses: 4 },
        { ...bucket(hour - 30 * HOUR, "claude-opus-5-5", 10), responses: 50 },
      ],
      now,
    );
    expect(s.responsesToday).toBe(4);
  });
});

describe("costo y herramientas", () => {
  it("estima el costo de hoy, lo ahorrado por caché y las herramientas más usadas", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const s = summarize(
      [
        {
          ...bucket(hour, "claude-opus-5-5", 1_000_000),
          cacheRead: 10_000_000,
          tools: { Bash: 3, Read: 5 },
        },
        { ...bucket(hour, "claude-sonnet-5-5", 1_000_000), cacheRead: 0, tools: { Bash: 4 } },
        { ...bucket(hour, "gpt-5-codex", 500), provider: "codex", cacheRead: 0 },
      ],
      now,
    );
    // Opus 5.5: 1 M de entrada ($4) + 10 M de caché ($2); Sonnet 5.5: 1 M de entrada ($2).
    expect(s.costToday.input).toBeCloseTo(6);
    expect(s.costToday.cacheRead).toBeCloseTo(2);
    expect(s.savedToday).toBeCloseTo(38);
    expect(s.unpricedToday).toBe(500);
    expect(s.modelCosts.map((m) => m.model)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
    expect(s.tools).toEqual([
      { name: "Bash", count: 7 },
      { name: "Read", count: 5 },
    ]);
  });

  it("suma el costo y la herramienta principal de cada conversación", () => {
    const now = new Date(2026, 10, 15, 18, 30).getTime();
    const hour = now - (now % HOUR);
    const result = usageByConversation(
      [
        {
          ...bucket(hour, "claude-opus-5-5", 1_000_000),
          cacheRead: 0,
          conversation: "a",
          tools: { Edit: 2, Bash: 9 },
        },
      ],
      now,
    );
    expect(result.a?.cost).toBeCloseTo(4);
    expect(result.a?.topTool).toEqual({ name: "Bash", count: 9 });
  });
});
