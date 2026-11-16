import { describe, expect, it } from "vitest";
import type { UsageBucket } from "@/lib/ipc";
import { formatTokens, fresh, modelName, summarize, summarizeByProvider } from "./usage-summary";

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
});
