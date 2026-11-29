import { describe, expect, it } from "vitest";
import { buildGraph } from "./graph-model";
import { GraphSim } from "./graph-sim";
import { LinkResolver } from "./note-links";

const NOTES = ["Inicio.md", "Ideas.md", "Proyectos/Lenz.md", "Proyectos/Hoja.md", "Suelta.md"];
const link = (target: string, markdown = false) => ({ target, markdown, line: 1, context: "" });
const LINKS = {
  "Inicio.md": [link("Ideas"), link("Lenz"), link("Lenz"), link("No existe")],
  "Proyectos/Lenz.md": [link("Hoja.md", true), link("Inicio")],
};

describe("grafo: datos", () => {
  const resolver = new LinkResolver(NOTES);

  it("une las notas enlazadas sin repetir aristas", () => {
    const graph = buildGraph(LINKS, resolver);
    expect(graph.nodes.map((n) => n.id)).toEqual(NOTES);
    expect(graph.edges).toHaveLength(3);
    const inicio = graph.nodes.find((n) => n.id === "Inicio.md");
    expect(inicio?.degree).toBe(2);
    expect(graph.nodes.find((n) => n.id === "Proyectos/Lenz.md")?.group).toBe("");
  });

  it("la categoría sale del frontmatter, sin distinguir mayúsculas", () => {
    const graph = buildGraph(LINKS, resolver, {
      categories: { "Inicio.md": "Ideas", "Ideas.md": "ideas", "Suelta.md": " " },
    });
    const group = (id: string) => graph.nodes.find((n) => n.id === id)?.group;
    expect(group("Inicio.md")).toBe("Ideas");
    expect(group("Ideas.md")).toBe("Ideas");
    expect(group("Suelta.md")).toBe("");
  });

  it("puede esconder las huérfanas y mostrar las que no existen", () => {
    const graph = buildGraph(LINKS, resolver, { orphans: false, ghosts: true });
    const ids = graph.nodes.map((n) => n.id);
    expect(ids).not.toContain("Suelta.md");
    expect(ids).toContain("?no existe");
    expect(graph.nodes.find((n) => n.ghost)?.label).toBe("No existe");
  });

  it("con `only`, solo esas notas y sus vecinas", () => {
    const graph = buildGraph(LINKS, resolver, { only: ["Ideas.md"] });
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(["Ideas.md", "Inicio.md"]);
    expect(buildGraph(LINKS, resolver, { only: [] }).nodes).toHaveLength(0);
  });

  it("el grafo local llega solo hasta la profundidad pedida", () => {
    const one = buildGraph(LINKS, resolver, { focus: "Ideas.md", depth: 1 });
    expect(one.nodes.map((n) => n.id).sort()).toEqual(["Ideas.md", "Inicio.md"]);
    const two = buildGraph(LINKS, resolver, { focus: "Ideas.md", depth: 2 });
    expect(two.nodes.map((n) => n.id)).toContain("Proyectos/Lenz.md");
  });
});

describe("grafo: simulación", () => {
  it("se queda quieta y deja juntos a los enlazados", () => {
    // Un triángulo enlazado y un nodo suelto.
    const sim = new GraphSim(4, [
      [0, 1],
      [1, 2],
      [0, 2],
    ]);
    sim.settle();
    expect(sim.running).toBe(false);
    const dist = (i: number, j: number) =>
      Math.hypot((sim.x[i] ?? 0) - (sim.x[j] ?? 0), (sim.y[i] ?? 0) - (sim.y[j] ?? 0));
    expect(dist(0, 1)).toBeLessThan(150);
    expect(dist(0, 1)).toBeGreaterThan(10);
    for (const v of [...sim.x, ...sim.y]) expect(Number.isFinite(v)).toBe(true);
  });

  it("no mueve los nodos sujetos", () => {
    const sim = new GraphSim(3, [[0, 1]]);
    sim.fixed[0] = 1;
    const before = [sim.x[0], sim.y[0]];
    for (let i = 0; i < 50; i += 1) sim.tick();
    expect([sim.x[0], sim.y[0]]).toEqual(before);
  });
});
