import { describe, expect, it } from "vitest";
import { inPool, onScreen, usePoolStore } from "./terminal-pool";

describe("pool de terminales", () => {
  it("deja en vivo solo las usadas más recientemente", () => {
    const { touch, release } = usePoolStore.getState();
    for (const id of ["a", "b", "c"]) touch(id);
    const order = () => usePoolStore.getState().order;
    expect(inPool(order(), "a", 2)).toBe(false);
    expect(inPool(order(), "c", 2)).toBe(true);
    touch("a");
    expect(inPool(order(), "a", 2)).toBe(true);
    expect(inPool(order(), "b", 2)).toBe(false);
    release("a");
    expect(inPool(order(), "b", 2)).toBe(true);
    expect(inPool(order(), "a", 2)).toBe(false);
  });
});

describe("terminal en pantalla", () => {
  const rect = { x: 0, y: 0, width: 640, height: 400 };
  it("se ve dentro del lienzo y casi en el borde", () => {
    expect(onScreen(rect, [0, 0, 1], 1000, 800)).toBe(true);
    expect(onScreen(rect, [-700, 0, 1], 1000, 800, 100)).toBe(true);
  });
  it("no se ve lejos del lienzo ni con el lienzo movido", () => {
    expect(onScreen(rect, [-2000, 0, 1], 1000, 800)).toBe(false);
    expect(onScreen(rect, [0, 1500, 1], 1000, 800)).toBe(false);
    expect(onScreen({ ...rect, x: 5000 }, [0, 0, 0.5], 1000, 800)).toBe(false);
  });
});
