import { describe, expect, it } from "vitest";
import { imageMime, isExternal, previewKind, resolveLocal, slug } from "./preview";

describe("previewKind", () => {
  it("reconoce Markdown e imágenes", () => {
    expect(previewKind("C:\\repo\\README.md")).toBe("markdown");
    expect(previewKind("/repo/logo.PNG")).toBe("image");
    expect(previewKind("/repo/icon.svg")).toBe("image");
    expect(previewKind("/repo/main.rs")).toBeNull();
    expect(imageMime("a.jpg")).toBe("image/jpeg");
  });
});

describe("isExternal", () => {
  it("distingue enlaces web de rutas de Windows", () => {
    expect(isExternal("https://lenz.dev")).toBe(true);
    expect(isExternal("mailto:hola@x.com")).toBe(true);
    expect(isExternal("C:/repo/a.md")).toBe(false);
    expect(isExternal("./a.md")).toBe(false);
  });
});

describe("resolveLocal", () => {
  it("resuelve rutas relativas en Windows", () => {
    expect(resolveLocal("C:\\repo\\docs", "../img/logo%20azul.png", null)).toBe(
      "C:\\repo\\img\\logo azul.png",
    );
    expect(resolveLocal("C:\\repo\\docs", "./guia.md#uso", null)).toBe("C:\\repo\\docs\\guia.md");
    expect(resolveLocal("C:\\repo\\docs", "/README.md", "C:\\repo")).toBe("C:\\repo\\README.md");
  });

  it("resuelve rutas relativas en macOS", () => {
    expect(resolveLocal("/Users/ana/repo/docs", "../a.png", null)).toBe("/Users/ana/repo/a.png");
    expect(resolveLocal("/Users/ana/repo", "/b.md", "/Users/ana/repo")).toBe(
      "/Users/ana/repo/b.md",
    );
  });

  it("ignora anclas y enlaces externos", () => {
    expect(resolveLocal("C:\\repo", "#uso", null)).toBeNull();
    expect(resolveLocal("C:\\repo", "https://x.com/a.png", null)).toBeNull();
  });
});

describe("slug", () => {
  it("arma anclas como GitHub", () => {
    expect(slug("Cómo usar Lenz!")).toBe("cómo-usar-lenz");
    expect(slug("<code>pnpm dev</code> rápido")).toBe("pnpm-dev-rápido");
  });
});
