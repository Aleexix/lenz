import { describe, expect, it } from "vitest";
import { matchNote, rankNotes } from "./quick-open-rank";

const entries = [
  { path: "Proyectos/Lenz/Hoja de ruta.md", isDir: false, modified: 3 },
  { path: "Proyectos/Lenz/Lenz.md", isDir: false, modified: 9 },
  { path: "Ideas sueltas.md", isDir: false, modified: 5 },
  { path: "Recursos/Guía de Markdown.md", isDir: false, modified: 1 },
  { path: "Proyectos", isDir: true, modified: 0 },
];

describe("buscador rápido", () => {
  it("sin texto, las más recientes primero (y sin carpetas)", () => {
    expect(rankNotes(entries, "").map((r) => r.path)).toEqual([
      "Proyectos/Lenz/Lenz.md",
      "Ideas sueltas.md",
      "Proyectos/Lenz/Hoja de ruta.md",
      "Recursos/Guía de Markdown.md",
    ]);
  });

  it("encuentra por partes del nombre, sin tildes ni mayúsculas", () => {
    expect(rankNotes(entries, "guia")[0]?.path).toBe("Recursos/Guía de Markdown.md");
    expect(rankNotes(entries, "hdr")[0]?.path).toBe("Proyectos/Lenz/Hoja de ruta.md");
    expect(matchNote("Ideas sueltas.md", "sue")?.marks).toEqual([6, 7, 8]);
  });

  it("lo que empieza igual gana", () => {
    expect(rankNotes(entries, "le")[0]?.path).toBe("Proyectos/Lenz/Lenz.md");
  });

  it("si no está en el nombre, mira la carpeta", () => {
    expect(rankNotes(entries, "recursos").map((r) => r.path)).toEqual([
      "Recursos/Guía de Markdown.md",
    ]);
    expect(rankNotes(entries, "zzz")).toEqual([]);
  });
});
