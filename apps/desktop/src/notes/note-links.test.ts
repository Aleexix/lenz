import { describe, expect, it } from "vitest";
import { findLinks, LinkResolver, normalizeRelative, relativeTo, rewriteLinks } from "./note-links";
import { replacePrefix } from "./note-paths";

const NOTES = [
  "Inicio.md",
  "Ideas sueltas.md",
  "Proyectos/Lenz/Lenz.md",
  "Proyectos/Lenz/Hoja de ruta.md",
  "Proyectos/Tienda/Tienda online.md",
  "Diario/Lenz.md",
];

describe("enlaces: leerlos", () => {
  it("encuentra los de Obsidian y los de Markdown, pero no los del código", () => {
    const text = [
      "Ver [[Lenz]] y [[Hoja de ruta#Fase 2|la hoja]].",
      "Un [enlace](Recursos/Gu%C3%ADa%20de%20Markdown.md#texto) y [web](https://x.dev/a.md).",
      "`[[no es enlace]]` y ![[imagen.png]]",
      "```",
      "[[tampoco]]",
      "```",
      "[otro](<Ideas sueltas.md>)",
    ].join("\n");
    const links = findLinks(text);
    expect(links.map((l) => [l.target, l.markdown, l.heading, l.alias, l.embed])).toEqual([
      ["Lenz", false, null, null, false],
      ["Hoja de ruta", false, "Fase 2", "la hoja", false],
      ["Recursos/Guía de Markdown.md", true, "texto", "enlace", false],
      ["imagen.png", false, null, null, true],
      ["Ideas sueltas.md", true, null, "otro", false],
    ]);
    const second = links[1];
    expect(text.slice(second?.targetFrom, second?.targetTo)).toBe("Hoja de ruta");
    const md = links[2];
    expect(text.slice(md?.targetFrom, md?.targetTo)).toBe("Recursos/Gu%C3%ADa%20de%20Markdown.md");
  });

  it("normaliza y calcula rutas relativas", () => {
    expect(normalizeRelative("a/./b/../c.md")).toBe("a/c.md");
    expect(normalizeRelative("../fuera.md")).toBeNull();
    expect(relativeTo("Proyectos/Lenz", "Inicio.md")).toBe("../../Inicio.md");
    expect(relativeTo("Proyectos/Lenz", "Proyectos/Tienda/Tienda online.md")).toBe(
      "../Tienda/Tienda online.md",
    );
    expect(relativeTo("", "Diario/Lenz.md")).toBe("Diario/Lenz.md");
  });
});

describe("enlaces: resolverlos", () => {
  const resolver = new LinkResolver(NOTES);

  it("por nombre, sin mayúsculas, prefiriendo la misma carpeta", () => {
    expect(resolver.resolve({ target: "ideas SUELTAS", markdown: false }, "Inicio.md")).toBe(
      "Ideas sueltas.md",
    );
    expect(resolver.resolve({ target: "Lenz", markdown: false }, "Diario/Hoy.md")).toBe(
      "Diario/Lenz.md",
    );
    expect(resolver.resolve({ target: "Lenz", markdown: false }, "Inicio.md")).toBe(
      "Diario/Lenz.md",
    );
    expect(resolver.resolve({ target: "Lenz/Lenz", markdown: false }, "Inicio.md")).toBe(
      "Proyectos/Lenz/Lenz.md",
    );
    expect(resolver.resolve({ target: "No existe", markdown: false }, "Inicio.md")).toBeNull();
  });

  it("los de Markdown, relativos a la nota", () => {
    expect(
      resolver.resolve({ target: "../../Inicio.md", markdown: true }, "Proyectos/Lenz/Lenz.md"),
    ).toBe("Inicio.md");
  });

  it("el enlace más corto usa la ruta solo si el nombre se repite", () => {
    expect(resolver.shortest("Ideas sueltas.md")).toBe("Ideas sueltas");
    expect(resolver.shortest("Proyectos/Lenz/Lenz.md")).toBe("Proyectos/Lenz/Lenz");
  });
});

describe("enlaces: arreglarlos al renombrar", () => {
  it("cambia los que apuntaban a la nota renombrada y respeta sección y alias", () => {
    const before = new LinkResolver(NOTES);
    const move = (p: string) => (p === "Ideas sueltas.md" ? "Ideas.md" : p);
    const after = new LinkResolver(NOTES.map(move));
    const text = "[[Ideas sueltas]], [[ideas sueltas#Grafo|el grafo]] y [x](Ideas%20sueltas.md)";
    const result = rewriteLinks(text, "Inicio.md", "Inicio.md", before, after, move);
    expect(result.text).toBe("[[Ideas]], [[Ideas#Grafo|el grafo]] y [x](Ideas.md)");
    expect(result.changed).toBe(3);
  });

  it("mover una carpeta solo toca los enlaces con ruta", () => {
    const before = new LinkResolver(NOTES);
    const move = (p: string) => replacePrefix(p, "Proyectos/Tienda", "Negocios");
    const after = new LinkResolver(NOTES.map(move));
    const text = "[[Tienda online]] y [[Proyectos/Tienda/Tienda online]]";
    const result = rewriteLinks(text, "Inicio.md", "Inicio.md", before, after, move);
    expect(result.text).toBe("[[Tienda online]] y [[Tienda online]]");
    expect(result.changed).toBe(1);
  });

  it("si la nota que enlaza se mueve, arregla sus enlaces Markdown", () => {
    const before = new LinkResolver(NOTES);
    const move = (p: string) => (p === "Inicio.md" ? "Archivo/Inicio.md" : p);
    const after = new LinkResolver(NOTES.map(move));
    const result = rewriteLinks(
      "[a](Ideas%20sueltas.md) [[Ideas sueltas]]",
      "Inicio.md",
      "Archivo/Inicio.md",
      before,
      after,
      move,
    );
    expect(result.text).toBe("[a](../Ideas%20sueltas.md) [[Ideas sueltas]]");
  });

  it("un nombre que pasa a repetirse se escribe con su ruta", () => {
    const before = new LinkResolver(NOTES);
    const move = (p: string) => (p === "Ideas sueltas.md" ? "Ideas sueltas/Lenz.md" : p);
    const after = new LinkResolver(NOTES.map(move));
    const result = rewriteLinks("[[Ideas sueltas]]", "Inicio.md", "Inicio.md", before, after, move);
    expect(result.text).toBe("[[Ideas sueltas/Lenz]]");
  });
});
