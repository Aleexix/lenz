import { describe, expect, it } from "vitest";
import { snapOffset } from "./pixel-snap";

describe("snapOffset", () => {
  it("no mueve lo que ya cae en un píxel físico entero", () => {
    expect(snapOffset(20, 1.5)).toBeCloseTo(0);
    expect(snapOffset(37, 1)).toBeCloseTo(0);
  });

  it("al 150 %, 1 px CSS queda en medio píxel físico y se corrige", () => {
    const dx = snapOffset(21, 1.5);
    expect(Number.isInteger(Math.round((21 + dx) * 1.5 * 1e6) / 1e6)).toBe(true);
    expect(Math.abs(dx)).toBeLessThanOrEqual(0.5 / 1.5);
  });

  it("descuenta la escala del lienzo", () => {
    const dx = snapOffset(10.25, 2, 0.5);
    expect(Number.isInteger((10.25 + dx * 0.5) * 2)).toBe(true);
  });
});
