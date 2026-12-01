import { describe, expect, it } from "vitest";
import { findHighlights, highlightEdit, wrapHighlight } from "./highlight";

const apply = (
  line: string,
  from: number,
  to: number,
  color: Parameters<typeof highlightEdit>[3],
) => {
  const edit = highlightEdit(line, from, to, color);
  return edit ? line.slice(0, edit.from) + edit.insert + line.slice(edit.to) : line;
};

describe("subrayado de notas", () => {
  it("encuentra el amarillo de Obsidian y los colores de Highlightr", () => {
    const line = 'a ==uno== b <mark style="background: #4ADE8059;">dos</mark>';
    const found = findHighlights(line);
    expect(found.map((m) => [line.slice(m.innerFrom, m.innerTo), m.color])).toEqual([
      ["uno", "yellow"],
      ["dos", "green"],
    ]);
    expect(findHighlights("a == b == c")).toEqual([]);
  });

  it("subraya lo elegido sin los espacios de los bordes", () => {
    expect(apply("hola mundo", 4, 10, "yellow")).toBe("hola ==mundo==");
    expect(apply("hola mundo", 0, 4, "blue")).toBe(`${wrapHighlight("hola", "blue")} mundo`);
  });

  it("alterna, cambia de color y quita", () => {
    expect(apply("x ==hola== y", 4, 8, "yellow")).toBe("x hola y");
    expect(apply("x ==hola== y", 4, 8, "red")).toBe(`x ${wrapHighlight("hola", "red")} y`);
    expect(apply("x ==hola== y", 5, 5, null)).toBe("x hola y");
    expect(apply("sin nada", 0, 3, null)).toBe("sin nada");
  });
});
