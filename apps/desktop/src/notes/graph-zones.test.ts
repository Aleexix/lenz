import { describe, expect, it } from "vitest";
import { gridOf, ZONE_SIZE, zoneAt, zoneCenter, zoneLines } from "./graph-zones";

describe("zonas del grafo", () => {
  it("arma la cuadrícula según cuántas zonas hay", () => {
    expect(gridOf(2)).toEqual([2, 1]);
    expect(gridOf(3)).toEqual([3, 1]);
    expect(gridOf(4)).toEqual([2, 2]);
    expect(gridOf(6)).toEqual([3, 2]);
    expect(gridOf(9)).toEqual([3, 3]);
  });

  it("con 4, la cruz pasa por el origen", () => {
    expect(zoneLines(4)).toEqual({ xs: [0], ys: [0] });
    expect(zoneAt(4, -10, -10)).toBe(0);
    expect(zoneAt(4, 10, -10)).toBe(1);
    expect(zoneAt(4, -10, 10)).toBe(2);
    expect(zoneAt(4, 10, 10)).toBe(3);
  });

  it("las zonas de los bordes siguen hasta el infinito", () => {
    expect(zoneAt(3, -99999, 0)).toBe(0);
    expect(zoneAt(3, 0, 0)).toBe(1);
    expect(zoneAt(3, 99999, 99999)).toBe(2);
    expect(zoneAt(9, 99999, 99999)).toBe(8);
  });

  it("el centro de cada zona cae en esa zona", () => {
    for (const count of [2, 3, 4, 6, 9] as const)
      for (let i = 0; i < count; i += 1) {
        const [x, y] = zoneCenter(count, i);
        expect(zoneAt(count, x, y)).toBe(i);
      }
    expect(zoneCenter(2, 1)).toEqual([ZONE_SIZE / 2, 0]);
  });
});
