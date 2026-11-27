import { describe, expect, it } from "vitest";
import { relativeTime } from "./ActivityPanel";

describe("tiempo relativo de la actividad", () => {
  const now = Date.UTC(2026, 10, 26, 12, 0, 0);

  it("lo reciente es 'ahora'", () => {
    expect(relativeTime(now - 10_000, now, "es", "ahora")).toBe("ahora");
  });

  it("usa minutos, horas y días en el idioma pedido", () => {
    expect(relativeTime(now - 5 * 60_000, now, "en", "now")).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }).format(-5, "minute"),
    );
    expect(relativeTime(now - 3 * 3_600_000, now, "es", "ahora")).toBe(
      new Intl.RelativeTimeFormat("es", { numeric: "auto", style: "short" }).format(-3, "hour"),
    );
    expect(relativeTime(now - 2 * 86_400_000, now, "es", "ahora")).toBe(
      new Intl.RelativeTimeFormat("es", { numeric: "auto", style: "short" }).format(-2, "day"),
    );
  });
});
