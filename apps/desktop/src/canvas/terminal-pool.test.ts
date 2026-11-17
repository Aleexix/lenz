import { describe, expect, it } from "vitest";
import { inPool, usePoolStore } from "./terminal-pool";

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
