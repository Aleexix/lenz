import { describe, expect, it } from "vitest";
import { flowOf } from "./flow-highlight";
import type { FlowEdge } from "./types";

const edge = (source: string, target: string): FlowEdge => ({
  id: `${source}>${target}`,
  source,
  target,
  type: "flow",
});

describe("flujo de un nodo", () => {
  // nota → tarea → terminal, y otra nota → terminal (rama aparte).
  const edges = [edge("nota", "tarea"), edge("tarea", "term"), edge("otra", "term")];

  it("ilumina lo que lo alimenta y lo que sigue, sin ramas ajenas", () => {
    const flow = flowOf("tarea", edges);
    expect(flow.active).toBe(true);
    expect([...flow.nodes].sort()).toEqual(["nota", "tarea", "term"]);
    expect(flow.edges.has("otra>term")).toBe(false);
  });

  it("un nodo sin conexiones no ilumina nada", () => {
    expect(flowOf("suelto", edges).active).toBe(false);
  });
});
