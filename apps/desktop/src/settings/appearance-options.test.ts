import { describe, expect, it } from "vitest";
import { accentColors, mix, parseTheme } from "./appearance-options";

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
});
