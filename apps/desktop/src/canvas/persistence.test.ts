import { describe, expect, it } from "vitest";
import { parseCanvas, serializeCanvas } from "./persistence";
import { emptyTask, emptyTimer, type LenzNode } from "./types";

const nodes: LenzNode[] = [
  {
    id: "squad-1",
    type: "squad",
    position: { x: -40, y: -60 },
    width: 400,
    height: 300,
    selected: true,
    data: { title: "Squad", color: "#4fd1a1", members: ["task-1"], drop: true },
  },
  {
    id: "task-1",
    type: "task",
    position: { x: 0, y: 0 },
    selected: true,
    data: { ...emptyTask("LNZ-1"), description: "detalle", priority: "high", tags: ["ui"] },
  },
  { id: "note-1", type: "note", position: { x: 400, y: 0 }, data: { text: "hola" } },
  {
    id: "sess-1",
    type: "terminal",
    position: { x: 800, y: 0 },
    data: { title: "pwsh", sessionId: "sess-1", exited: true, exitCode: 0 },
  },
  {
    id: "sess-2",
    type: "terminal",
    position: { x: 0, y: 600 },
    width: 820,
    height: 520,
    data: { title: "claude", sessionId: "sess-2", exited: false, exitCode: null },
  },
];

describe("persistencia del lienzo", () => {
  it("guarda y vuelve a leer nodos, conexiones y viewport", () => {
    const json = serializeCanvas({
      nodes,
      edges: [
        { id: "e1", source: "note-1", target: "task-1", type: "flow", data: { label: "ver" } },
      ],
      viewport: { x: 10, y: 20, zoom: 0.8 },
    });
    const back = parseCanvas(json);
    expect(back?.viewport).toEqual({ x: 10, y: 20, zoom: 0.8 });
    expect(back?.edges).toEqual([
      { id: "e1", source: "note-1", target: "task-1", type: "flow", data: { label: "ver" } },
    ]);
    const task = back?.nodes.find((n) => n.id === "task-1");
    expect(task?.type === "task" && task.data).toMatchObject({
      description: "detalle",
      priority: "high",
      tags: ["ui"],
    });
    // Sin estados de la interfaz.
    expect(back?.nodes.every((n) => !n.selected)).toBe(true);
    const squad = back?.nodes[0];
    expect(squad?.type === "squad" && squad.data.drop).toBeFalsy();
    // La terminal guarda su posición y, si se cambió, su tamaño.
    const term = back?.nodes.find((n) => n.id === "sess-1");
    expect(term?.position).toEqual({ x: 800, y: 0 });
    expect(term?.width).toBeUndefined();
    const resized = back?.nodes.find((n) => n.id === "sess-2");
    expect([resized?.width, resized?.height]).toEqual([820, 520]);
  });

  it("lee documentos viejos: completa lo que falta y descarta lo inválido", () => {
    const old = JSON.stringify({
      version: 1,
      nodes: [
        { id: "t", type: "task", x: 0, y: 0, data: { code: "LNZ-2", title: "vieja", items: [] } },
        { id: "x", type: "desconocido", x: 0, y: 0 },
        { type: "note" },
      ],
      edges: [{ id: "e", source: "t", target: "no-existe" }],
    });
    const back = parseCanvas(old);
    expect(back?.nodes).toHaveLength(1);
    const task = back?.nodes[0];
    expect(task?.type === "task" && task.data).toMatchObject({
      title: "vieja",
      description: "",
      priority: "medium",
      tags: [],
    });
    expect(back?.edges).toEqual([]);
    expect(back?.viewport).toBeNull();
  });

  it("devuelve null si el JSON no sirve", () => {
    expect(parseCanvas("no es json")).toBeNull();
    expect(parseCanvas("[]")).toBeNull();
  });

  it("guarda temporizadores y métricas, y corrige datos raros", () => {
    const json = serializeCanvas({
      nodes: [
        {
          id: "timer-1",
          type: "timer",
          position: { x: 0, y: 0 },
          data: { ...emptyTimer(), label: "foco", startedAt: 1000, elapsedMs: 500 },
        },
        {
          id: "metrics-1",
          type: "metrics",
          position: { x: 0, y: 0 },
          data: { provider: "claude" },
        },
      ],
      edges: [],
      viewport: null,
    });
    const back = parseCanvas(json);
    const timer = back?.nodes.find((n) => n.id === "timer-1");
    expect(timer?.type === "timer" && timer.data).toMatchObject({ label: "foco", startedAt: 1000 });
    const metrics = back?.nodes.find((n) => n.id === "metrics-1");
    expect(metrics?.type === "metrics" && metrics.data.provider).toBe("claude");

    const odd = parseCanvas(
      JSON.stringify({
        nodes: [{ id: "t", type: "timer", x: 0, y: 0, data: { mode: "x", durationMs: -5 } }],
      }),
    );
    const t = odd?.nodes[0];
    expect(t?.type === "timer" && t.data).toEqual(emptyTimer());
  });

  it("guarda navegadores con su tamaño", () => {
    const browser: LenzNode = {
      id: "browser-a1b2c3d4",
      type: "browser",
      position: { x: 900, y: 40 },
      width: 760,
      height: 540,
      data: { title: "Navegador" },
    };
    const back = parseCanvas(serializeCanvas({ nodes: [browser], edges: [], viewport: null }));
    expect(back?.nodes).toEqual([{ ...browser, dragHandle: ".node-drag-handle" }]);
    const bare = parseCanvas(
      JSON.stringify({ version: 1, nodes: [{ id: "browser-x", type: "browser", x: 0, y: 0 }] }),
    );
    expect(bare?.nodes[0]).toMatchObject({ type: "browser", data: { title: "Navegador" } });
  });
});
