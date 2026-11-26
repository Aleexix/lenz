import { describe, expect, it } from "vitest";
import { agentSpots, COLS, ROWS } from "./agent-field-layout";

describe("logos de la bienvenida", () => {
  const spots = agentSpots();

  it("llena todas las celdas menos las seis del centro, que son del texto", () => {
    expect(spots).toHaveLength(COLS * ROWS - 6);
  });

  it("deja libre el centro y no se sale de la pantalla", () => {
    for (const s of spots) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(100);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(100);
      const inText = s.x > 36 && s.x < 64 && s.y > 25 && s.y < 75;
      expect(inText).toBe(false);
    }
  });

  it("con menos logos que celdas, deja vacías las más cercanas al texto", () => {
    const fewer = agentSpots(spots.length - 2);
    expect(fewer).toHaveLength(spots.length - 2);
    const near = (s: { x: number; y: number }) => Math.hypot(s.x - 50, (s.y - 50) * 0.6);
    const dropped = spots.filter(
      (s) => !fewer.includes(s) && !fewer.some((f) => f.x === s.x && f.y === s.y),
    );
    expect(dropped).toHaveLength(2);
    const closestKept = Math.min(...fewer.map(near));
    for (const d of dropped) expect(near(d)).toBeLessThanOrEqual(closestKept);
  });

  it("siempre reparte igual", () => {
    expect(agentSpots()).toEqual(spots);
  });
});
