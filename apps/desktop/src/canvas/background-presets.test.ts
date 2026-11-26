import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { es } from "@/i18n/es";
import { BACKGROUND_GROUPS } from "./background-presets";

const presets = BACKGROUND_GROUPS.flatMap((g) => g.presets);

describe("fondos incluidos", () => {
  it("cada imagen está en un grupo con nombre (ninguna cae en «Otros»)", () => {
    expect(presets.length).toBeGreaterThan(0);
    expect(BACKGROUND_GROUPS.map((g) => g.id)).not.toContain("other");
  });

  it("cada fondo tiene nombre en español y en inglés, y su miniatura", () => {
    for (const p of presets) {
      expect(es.settings.canvas.presetNames[p.id], p.id).toBeTruthy();
      expect(en.settings.canvas.presetNames[p.id], p.id).toBeTruthy();
      expect(p.thumb, p.id).not.toBe(p.url);
    }
  });

  it("no hay nombres de fondos que ya no existen", () => {
    const ids = new Set(presets.map((p) => p.id));
    expect(Object.keys(es.settings.canvas.presetNames).filter((id) => !ids.has(id))).toEqual([]);
  });
});
