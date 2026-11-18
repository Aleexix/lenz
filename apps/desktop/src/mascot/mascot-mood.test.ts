import { describe, expect, it } from "vitest";
import { es } from "@/i18n/es";
import {
  CELEBRATE_MS,
  type MascotAgent,
  type MascotTexts,
  mascotMood,
  SLEEP_AFTER_MS,
  shortDuration,
} from "./mascot-mood";

const NOW = 1_800_000_000_000;
const texts: MascotTexts = {
  ...es.mascot,
  tips: es.mascot.tips({
    search: "Ctrl Shift F",
    next: "Ctrl Tab",
    settings: "Ctrl ,",
    paste: "Ctrl V",
  }),
};
const agent = (
  name: string,
  state: MascotAgent["state"],
  since = NOW / 1000 - 90,
): MascotAgent => ({
  sessionId: `s-${name}`,
  name,
  state,
  since,
});
const mood = (
  agents: MascotAgent[],
  reaction: Parameters<typeof mascotMood>[1] = null,
  last = NOW,
) => mascotMood(agents, reaction, NOW, last, texts);

describe("mascotMood", () => {
  it("si alguien espera, avisa y lleva a esa sesión", () => {
    const view = mood([agent("api", "working"), agent("web", "waiting"), agent("db", "waiting")]);
    expect(view.mood).toBe("waiting");
    expect(view.target).toBe("s-web");
    expect(view.message).toBe("¡web te necesita! (y 1 más) Clic para ir.");
    expect(view.working).toBe(1);
  });

  it("celebra un proceso que terminó bien y avisa si terminó con error", () => {
    const done = {
      kind: "done" as const,
      sessionId: "s-api",
      name: "api",
      code: 0,
      at: NOW - 1000,
    };
    expect(mood([], done)).toMatchObject({
      mood: "celebrate",
      target: "s-api",
      message: "¡api terminó! 🎉",
    });
    const failed = { ...done, kind: "failed" as const, code: 2 };
    expect(mood([], failed)).toMatchObject({ mood: "waiting", target: "s-api" });
    expect(mood([], failed).message).toContain("código 2");
    expect(mood([], { ...done, at: NOW - CELEBRATE_MS - 1 }).mood).toBe("idle");
  });

  it("cuenta los agentes que trabajan", () => {
    expect(mood([agent("api", "working")]).message).toBe("api está trabajando… 1 min");
    const two = mood([agent("a", "working"), agent("b", "working")]);
    expect(two.mood).toBe("working");
    expect(two.working).toBe(2);
  });

  it("da consejos y se duerme sin actividad", () => {
    expect(texts.tips).toContain(mood([]).message);
    expect(mood([], null, NOW - SLEEP_AFTER_MS - 1).mood).toBe("sleep");
  });
});

describe("shortDuration", () => {
  it("formatea corto", () => {
    expect(shortDuration(45)).toBe("45 s");
    expect(shortDuration(600)).toBe("10 min");
    expect(shortDuration(3900)).toBe("1 h 5 min");
  });
});
