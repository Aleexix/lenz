import { describe, expect, it } from "vitest";
import { insertIndex, tabColor, tabLabel } from "./tab-identity";

describe("identidad de pestañas", () => {
  it("el color es estable para una sesión", () => {
    expect(tabColor("s12-3")).toBe(tabColor("s12-3"));
  });

  it("sin nombre muestra Terminal N", () => {
    expect(tabLabel("", 0)).toBe("Terminal 1");
    expect(tabLabel("  ", 2)).toBe("Terminal 3");
    expect(tabLabel("api", 0)).toBe("api");
  });

  it("calcula dónde insertar según la mitad de cada pestaña", () => {
    const tabs: [number, number][] = [
      [0, 100],
      [100, 200],
      [200, 300],
    ];
    expect(insertIndex(10, tabs)).toBe(0);
    expect(insertIndex(60, tabs)).toBe(1);
    expect(insertIndex(160, tabs)).toBe(2);
    expect(insertIndex(290, tabs)).toBe(3);
  });
});
