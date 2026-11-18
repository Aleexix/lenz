import { describe, expect, it } from "vitest";
import { crispViewport } from "./crisp-viewport";

describe("vista nítida", () => {
  it("redondea el desplazamiento a píxeles del dispositivo", () => {
    expect(crispViewport({ x: 226.4, y: 63.5, zoom: 1 }, { x: 0, y: 0 })).toEqual({
      x: 226,
      y: 64,
      zoom: 1,
    });
    // Con pantalla al 150%, medio píxel CSS ya no es un píxel entero.
    expect(crispViewport({ x: 10.3, y: 0, zoom: 1 }, { x: 0, y: 0 }, 1.5).x).toBeCloseTo(10.0);
  });

  it("cerca del 100% fija el zoom en 1 sin mover el punto de anclaje", () => {
    const anchor = { x: 500, y: 300 };
    const v = crispViewport({ x: 100, y: 50, zoom: 0.97 }, anchor);
    expect(v.zoom).toBe(1);
    // El punto del lienzo bajo el anclaje es el mismo antes y después.
    const before = { x: (anchor.x - 100) / 0.97, y: (anchor.y - 50) / 0.97 };
    expect((anchor.x - v.x) / v.zoom).toBeCloseTo(before.x, 0);
    expect((anchor.y - v.y) / v.zoom).toBeCloseTo(before.y, 0);
  });

  it("lejos del 100% respeta el zoom elegido", () => {
    expect(crispViewport({ x: 0, y: 0, zoom: 0.6 }, { x: 0, y: 0 }).zoom).toBe(0.6);
  });

  it("al alejarse de a poco desde el 100% no lo devuelve al 100%", () => {
    expect(crispViewport({ x: 0, y: 0, zoom: 0.98 }, { x: 0, y: 0 }, 1, 1).zoom).toBe(0.98);
    expect(crispViewport({ x: 0, y: 0, zoom: 0.96 }, { x: 0, y: 0 }, 1, 0.98).zoom).toBe(0.96);
    // Acercándose sí.
    expect(crispViewport({ x: 0, y: 0, zoom: 0.97 }, { x: 0, y: 0 }, 1, 0.8).zoom).toBe(1);
  });
});
