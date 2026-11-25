import { describe, expect, it } from "vitest";
import { accentColors, BUILTIN_THEMES, mix, parseTheme } from "./appearance-options";

describe("temas", () => {
  it("lee un tema importado y completa lo opcional", () => {
    const theme = parseTheme(
      {
        name: "  Noche  ",
        accent: "#ff0000",
        dark: { rail: "#000000", bg: "#101010", surface: "#202020", text: "#ffffff" },
      },
      "custom-1",
    );
    expect(theme).toMatchObject({ id: "custom-1", name: "Noche", accent: "#ff0000", custom: true });
    expect(theme?.dark?.raised).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme?.light).toBeUndefined();
  });

  it("rechaza temas sin nombre, sin paletas o con colores inválidos", () => {
    expect(parseTheme({ dark: {} }, "custom-1")).toBeNull();
    expect(parseTheme({ name: "x" }, "custom-1")).toBeNull();
    expect(
      parseTheme(
        { name: "x", dark: { rail: "red", bg: "#000000", surface: "#000000", text: "#ffffff" } },
        "custom-1",
      ),
    ).toBeNull();
  });

  it("mezcla colores y arma el acento para cada modo", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(accentColors("electric", "dark")).toEqual({ strong: "#2f6bf0", soft: "#5b9bff" });
    expect(accentColors("electric", "light").strong).toBe("#2f6bf0");
    expect(accentColors("nada", "dark").strong).toBe("#2f6bf0");
  });

  it("el tema Rojo trae los dos modos y un acento legible con texto blanco", () => {
    const ruby = BUILTIN_THEMES.find((x) => x.id === "ruby");
    expect(ruby?.dark).toBeDefined();
    expect(ruby?.light).toBeDefined();
    const luminance = (hex: string) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const strong = accentColors("ruby", "dark").strong;
    expect(1.05 / (luminance(strong) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
