import { describe, expect, it } from "vitest";
import { parseIndex } from "./catalog";

const SHA = "a".repeat(64);
const file = (path: string, size = 10) => ({ path, size, sha256: SHA });
const skill = (over: Record<string, unknown> = {}) => ({
  id: "mi-skill",
  name: "mi-skill",
  description: "Hace algo útil.",
  category: "git",
  license: "MIT",
  source: "https://github.com/autor/repo",
  hash: SHA,
  files: [file("SKILL.md"), file("scripts/run.sh")],
  ...over,
});
const index = (...skills: unknown[]) => ({ version: 1, skills });

describe("parseIndex", () => {
  it("lee una skill válida, con sus rutas en partes", () => {
    const [s, ...rest] = parseIndex(index(skill()));
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ id: "mi-skill", category: "git", license: "MIT" });
    expect(s?.files.map((f) => f.path)).toEqual([["SKILL.md"], ["scripts", "run.sh"]]);
  });

  it("rechaza un índice de otra versión", () => {
    expect(() => parseIndex({ version: 2, skills: [] })).toThrow();
    expect(() => parseIndex(null)).toThrow();
  });

  it("descarta skills con rutas que saldrían de su carpeta", () => {
    for (const path of ["../fuera.md", "a/../../b", "/abs.md", "C:\\x.md", "a//b", ""]) {
      expect(parseIndex(index(skill({ files: [file("SKILL.md"), file(path)] })))).toEqual([]);
    }
  });

  it("descarta nombres que Claude Code no acepta, sin SKILL.md o demasiado grandes", () => {
    expect(parseIndex(index(skill({ id: "Mal Nombre" })))).toEqual([]);
    expect(parseIndex(index(skill({ id: "../x" })))).toEqual([]);
    expect(parseIndex(index(skill({ files: [file("otro.md")] })))).toEqual([]);
    expect(parseIndex(index(skill({ files: [file("SKILL.md", 300 * 1024)] })))).toEqual([]);
    expect(parseIndex(index(skill({ hash: "corto" })))).toEqual([]);
  });

  it("descarta archivos repetidos con otras mayúsculas", () => {
    expect(
      parseIndex(index(skill({ files: [file("SKILL.md"), file("a.md"), file("A.md")] }))),
    ).toEqual([]);
  });

  it("categoría desconocida pasa a other y una fuente que no es https se ignora", () => {
    const [s] = parseIndex(index(skill({ category: "nada", source: "javascript:alert(1)" })));
    expect(s).toMatchObject({ category: "other", source: null });
  });

  it("ignora ids repetidos y ordena por nombre", () => {
    const skills = parseIndex(
      index(
        skill({ id: "zeta", name: "zeta" }),
        skill({ id: "alfa", name: "alfa" }),
        skill({ id: "alfa" }),
      ),
    );
    expect(skills.map((s) => s.id)).toEqual(["alfa", "zeta"]);
  });
});
