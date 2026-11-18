import { describe, expect, it } from "vitest";
import { tagKind } from "./html-tags";

describe("tagKind", () => {
  it("agrupa las etiquetas por tipo", () => {
    expect(tagKind("html")).toBe("structure");
    expect(tagKind("HEAD")).toBe("structure");
    expect(tagKind("meta")).toBe("meta");
    expect(tagKind("script")).toBe("meta");
    expect(tagKind("div")).toBe("section");
    expect(tagKind("h1")).toBe("text");
    expect(tagKind("button")).toBe("form");
    expect(tagKind("svg")).toBe("form");
  });

  it("reconoce componentes propios", () => {
    expect(tagKind("mi-componente")).toBe("custom");
    expect(tagKind("Card")).toBe("custom");
    expect(tagKind("blink")).toBe("other");
  });
});
