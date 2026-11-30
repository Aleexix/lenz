import { describe, expect, it } from "vitest";
import { bootLines, decodeArt, decodeThresholds, scheduleLines, visibleSegments } from "./boot-log";

const texts = {
  daemon: "daemon",
  agents: "agentes",
  ready: "listo",
  missing: "no está",
  canvas: "lienzo",
  hello: "hola",
};

const plain = (line: { text: string }[]) => line.map((s) => s.text).join("");

describe("log de arranque", () => {
  it("muestra cada agente en columna, instalado o no", () => {
    const lines = bootLines(
      [
        { command: "claude", installed: true },
        { command: "agy", installed: false },
      ],
      texts,
    );
    expect(lines.map(plain)).toEqual([
      "$ lenz",
      "▸ daemon … ok",
      "▸ agentes",
      "   claude   ✓ listo",
      "   agy      · no está",
      "▸ lienzo … ok",
      "",
      "hola",
    ]);
  });

  it("escribe los caracteres en orden y agrupa por color", () => {
    const { chars, end } = scheduleLines(
      [
        [
          { text: "ab", tone: "accent" },
          { text: "c", tone: "plain" },
        ],
      ],
      { startMs: 0, charMs: 10, lineMs: 100 },
    );
    expect(chars.map((c) => c.at)).toEqual([0, 10, 20, 30]);
    expect(end).toBe(130);
    expect(visibleSegments(chars, 10)).toEqual([{ text: "ab", tone: "accent" }]);
    expect(visibleSegments(chars, Number.POSITIVE_INFINITY)).toEqual([
      { text: "ab", tone: "accent" },
      { text: "c\n", tone: "plain" },
    ]);
  });

  it("el dibujo termina igual al original", () => {
    const art = ["█▓ ", " ░█"];
    const thresholds = decodeThresholds(art, () => 0.5);
    expect(decodeArt(art, thresholds, 0)).toBe("   \n   ");
    expect(decodeArt(art, thresholds, 2)).toBe("█▓ \n ░█");
  });
});
