import { describe, expect, it } from "vitest";
import {
  absolutePath,
  buildTree,
  cleanName,
  flattenTree,
  isInside,
  noteFileName,
  noteTitle,
  parentOf,
  replacePrefix,
  uniqueName,
} from "./note-paths";

describe("rutas de notas", () => {
  it("arma la ruta absoluta con el separador de la bóveda", () => {
    expect(absolutePath("C:\\Notas", "a/b.md")).toBe("C:\\Notas\\a\\b.md");
    expect(absolutePath("/Users/ana/Notas/", "a/b.md")).toBe("/Users/ana/Notas/a/b.md");
    expect(absolutePath("/Users/ana/Notas", "")).toBe("/Users/ana/Notas");
  });

  it("separa carpeta, nombre y título", () => {
    expect(parentOf("a/b/c.md")).toBe("a/b");
    expect(parentOf("c.md")).toBe("");
    expect(noteTitle("a/Ideas.MD")).toBe("Ideas");
    expect(noteFileName("Ideas")).toBe("Ideas.md");
    expect(noteFileName("Ideas.md")).toBe("Ideas.md");
  });

  it("sabe qué está dentro de una carpeta y lo mueve con ella", () => {
    expect(isInside("a/b.md", "a")).toBe(true);
    expect(isInside("ab/b.md", "a")).toBe(false);
    expect(isInside("x.md", "")).toBe(true);
    expect(replacePrefix("a/b/c.md", "a/b", "z")).toBe("z/c.md");
    expect(replacePrefix("a/bc.md", "a/b", "z")).toBe("a/bc.md");
  });

  it("rechaza nombres que el sistema no acepta", () => {
    expect(cleanName("  Ideas  ")).toBe("Ideas");
    expect(cleanName("")).toBeNull();
    expect(cleanName("a/b")).toBeNull();
    expect(cleanName("¿qué?")).toBeNull();
    expect(cleanName("punto.")).toBeNull();
    expect(cleanName(".oculta")).toBeNull();
  });

  it("busca un nombre libre sin distinguir mayúsculas", () => {
    expect(uniqueName(["sin título.md", "a/Sin título 1.md"], "", "Sin título", ".md")).toBe(
      "Sin título 1.md",
    );
    expect(uniqueName(["a/Sin título.md"], "a", "Sin título", ".md")).toBe("Sin título 1.md");
  });
});

describe("árbol de notas", () => {
  const entries = [
    { path: "zeta.md", isDir: false, modified: 1 },
    { path: "Proyectos/nota 10.md", isDir: false, modified: 1 },
    { path: "Proyectos", isDir: true, modified: 0 },
    { path: "Proyectos/nota 2.md", isDir: false, modified: 1 },
    { path: "archivo", isDir: true, modified: 0 },
    { path: "Alfa.md", isDir: false, modified: 1 },
    { path: "huerfana/x.md", isDir: false, modified: 1 },
  ];

  it("pone las carpetas primero y ordena los números como números", () => {
    const tree = buildTree(entries);
    expect(tree.map((n) => n.name)).toEqual([
      "archivo",
      "huerfana",
      "Proyectos",
      "Alfa.md",
      "zeta.md",
    ]);
    const projects = tree.find((n) => n.name === "Proyectos");
    expect(projects?.children.map((n) => n.path)).toEqual([
      "Proyectos/nota 2.md",
      "Proyectos/nota 10.md",
    ]);
  });

  it("aplana solo las carpetas abiertas", () => {
    const rows = flattenTree(buildTree(entries), { Proyectos: true });
    expect(rows.map((r) => `${r.depth}:${r.node.name}`)).toEqual([
      "0:archivo",
      "0:huerfana",
      "0:Proyectos",
      "1:nota 2.md",
      "1:nota 10.md",
      "0:Alfa.md",
      "0:zeta.md",
    ]);
  });
});

describe("árbol de notas: orden y conteo", () => {
  const entries = [
    { path: "a", isDir: true, modified: 0 },
    { path: "a/vieja.md", isDir: false, modified: 1 },
    { path: "a/b/nueva.md", isDir: false, modified: 9 },
    { path: "z.md", isDir: false, modified: 5 },
    { path: "m.md", isDir: false, modified: 7 },
  ];

  it("cuenta las notas de cada carpeta, con sus subcarpetas", () => {
    const [a] = buildTree(entries);
    expect(a?.count).toBe(2);
    expect(a?.modified).toBe(9);
    expect(a?.children.find((n) => n.isDir)?.count).toBe(1);
  });

  it("ordena las notas por fecha, las más recientes primero", () => {
    expect(buildTree(entries, "modified").map((n) => n.name)).toEqual(["a", "m.md", "z.md"]);
  });
});
