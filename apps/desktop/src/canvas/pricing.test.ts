import { describe, expect, it } from "vitest";
import { bucketCost, cacheSavings, costTotal, formatUsd, priceOf } from "./pricing";

describe("precios de los modelos", () => {
  it("elige el prefijo más largo y acepta ids con fecha", () => {
    expect(priceOf("claude-opus-5-5")?.input).toBe(4);
    expect(priceOf("claude-opus-5")?.input).toBe(5);
    expect(priceOf("claude-opus-4-1-20250805")?.input).toBe(15);
    expect(priceOf("claude-sonnet-4-5-20250929")?.output).toBe(15);
    expect(priceOf("claude-haiku-4-5-20251001")?.input).toBe(1);
    expect(priceOf("gpt-5-codex")).toBeNull();
  });

  it("calcula el costo por parte, con la caché escrita a 1,25× la entrada", () => {
    const cost = bucketCost({
      model: "claude-opus-5-5",
      input: 1_000_000,
      output: 100_000,
      cacheWrite: 200_000,
      cacheRead: 10_000_000,
    });
    expect(cost).not.toBeNull();
    if (!cost) return;
    expect(cost.input).toBeCloseTo(4);
    expect(cost.output).toBeCloseTo(2);
    expect(cost.cacheWrite).toBeCloseTo(1);
    expect(cost.cacheRead).toBeCloseTo(2);
    expect(costTotal(cost)).toBeCloseTo(9);
    // 10 M leídos de caché en vez de entrada nueva: (4 - 0.2) × 10.
    expect(cacheSavings({ model: "claude-opus-5-5", cacheRead: 10_000_000 })).toBeCloseTo(38);
  });

  it("formatea dólares", () => {
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.004)).toBe("<$0.01");
    expect(formatUsd(3.456)).toBe("$3.46");
    expect(formatUsd(1530)).toBe("$1.5 k");
  });
});
