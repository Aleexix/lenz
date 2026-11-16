import { beforeEach, describe, expect, it } from "vitest";
import { SQUAD_PAD, SQUAD_TOP } from "@/canvas/layout";
import { isSquad, type LenzNode, type SquadNodeType } from "@/canvas/types";
import { useCanvasStore } from "./canvas-store";

const note = (id: string, x: number, y: number): LenzNode => ({
  id,
  type: "note",
  position: { x, y },
  measured: { width: 200, height: 100 },
  data: { text: id },
});

const squads = () => useCanvasStore.getState().nodes.filter(isSquad);
const onlySquad = (): SquadNodeType => {
  const [squad] = squads();
  if (!squad) throw new Error("no hay grupo");
  return squad;
};

beforeEach(() => {
  useCanvasStore.getState().clearHistory();
  useCanvasStore.setState({
    nodes: [note("a", 0, 0), note("b", 400, 0), note("c", 0, 600)],
    edges: [],
    dragPreview: null,
    focusId: null,
    menu: null,
  });
});

const select = (...ids: string[]) =>
  useCanvasStore.setState((s) => ({
    nodes: s.nodes.map((n) => ({ ...n, selected: ids.includes(n.id) })),
  }));

describe("grupos", () => {
  it("agrupa la selección y ajusta el marco a sus nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const squad = onlySquad();
    expect(squad.data.members).toEqual(["a", "b"]);
    expect(squad.position).toEqual({ x: -SQUAD_PAD, y: -SQUAD_TOP });
    expect(squad.width).toBe(600 + SQUAD_PAD * 2);
    expect(squad.height).toBe(100 + SQUAD_TOP + SQUAD_PAD);
  });

  it("mover el grupo mueve sus nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const squad = onlySquad();
    useCanvasStore.getState().onNodesChange([
      {
        type: "position",
        id: squad.id,
        position: { x: squad.position.x + 100, y: squad.position.y + 40 },
      },
    ]);
    const { nodes } = useCanvasStore.getState();
    expect(nodes.find((n) => n.id === "a")?.position).toEqual({ x: 100, y: 40 });
    expect(nodes.find((n) => n.id === "b")?.position).toEqual({ x: 500, y: 40 });
    expect(nodes.find((n) => n.id === "c")?.position).toEqual({ x: 0, y: 600 });
  });

  it("soltar un nodo dentro o fuera cambia los miembros", () => {
    select("a");
    useCanvasStore.getState().groupSelection();
    const squad = onlySquad();
    useCanvasStore.getState().commitDrop(["c"], squad.id);
    expect(onlySquad().data.members).toEqual(["a", "c"]);
    useCanvasStore.getState().commitDrop(["a"], null);
    expect(onlySquad().data.members).toEqual(["c"]);
  });

  it("borrar un nodo lo saca del grupo y quita sus conexiones", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    useCanvasStore.getState().connect("a", "b");
    useCanvasStore.getState().removeNodes(["b"]);
    expect(onlySquad().data.members).toEqual(["a"]);
    expect(useCanvasStore.getState().edges).toEqual([]);
  });

  it("desagrupar deja los nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    useCanvasStore.getState().ungroup(onlySquad().id);
    expect(squads()).toEqual([]);
    expect(useCanvasStore.getState().nodes).toHaveLength(3);
  });
});

describe("conexiones", () => {
  it("no duplica ni conecta un nodo consigo mismo", () => {
    const { connect } = useCanvasStore.getState();
    connect("a", "b");
    connect("a", "b");
    connect("a", "a");
    expect(useCanvasStore.getState().edges).toHaveLength(1);
  });

  it("conecta varios con uno de una vez y se deshace junto", () => {
    useCanvasStore.getState().connectMany([
      ["a", "c"],
      ["b", "c"],
      ["c", "c"],
      ["a", "c"],
    ]);
    expect(useCanvasStore.getState().edges.map((e) => `${e.source}>${e.target}`)).toEqual([
      "a>c",
      "b>c",
    ]);
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().edges).toEqual([]);
  });

  it("cambia el texto de una conexión y vacío vuelve al de la relación", () => {
    useCanvasStore.getState().connect("a", "b");
    const id = useCanvasStore.getState().edges[0]?.id ?? "";
    useCanvasStore.getState().renameEdge(id, "  revisa esto  ");
    expect(useCanvasStore.getState().edges[0]?.data).toEqual({ label: "revisa esto" });
    useCanvasStore.getState().renameEdge(id, "");
    expect(useCanvasStore.getState().edges[0]?.data).toEqual({});
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().edges[0]?.data).toEqual({ label: "revisa esto" });
  });

  it("insertar en una conexión la parte en dos", async () => {
    useCanvasStore.getState().connect("a", "b");
    const [edge] = useCanvasStore.getState().edges;
    if (!edge) throw new Error("sin conexión");
    useCanvasStore.getState().createAt("task", { kind: "insert", x: 300, y: 50, edgeId: edge.id });
    await Promise.resolve();
    const { nodes, edges } = useCanvasStore.getState();
    const task = nodes.find((n) => n.type === "task");
    expect(task).toBeDefined();
    expect(edges.map((e) => `${e.source}>${e.target}`).sort()).toEqual(
      [`a>${task?.id}`, `${task?.id}>b`].sort(),
    );
  });
});

describe("deshacer y rehacer", () => {
  it("deshace y rehace agrupar, borrar y conectar", () => {
    const store = useCanvasStore.getState();
    store.connect("a", "b");
    store.removeNodes(["c"]);
    expect(useCanvasStore.getState().nodes).toHaveLength(2);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().nodes).toHaveLength(3);
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().edges).toEqual([]);
    expect(useCanvasStore.getState().canUndo).toBe(false);

    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().edges).toHaveLength(1);
    expect(useCanvasStore.getState().canRedo).toBe(true);
  });

  it("escribir seguido en un nodo cuenta como un solo cambio", () => {
    const { patchData } = useCanvasStore.getState();
    patchData("a", "note", { text: "h" });
    patchData("a", "note", { text: "ho" });
    patchData("a", "note", { text: "hola" });
    useCanvasStore.getState().undo();
    const a = useCanvasStore.getState().nodes.find((n) => n.id === "a");
    expect(a?.type === "note" && a.data.text).toBe("a");
  });
});
