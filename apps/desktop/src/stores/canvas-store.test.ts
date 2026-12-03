import { applyEdgeChanges, applyNodeChanges } from "@xyflow/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  collapsedMembers,
  SQUAD_COLLAPSED_HEIGHT,
  SQUAD_PAD,
  SQUAD_TOP,
  snap,
} from "@/canvas/layout";
import { isSquad, type LenzNode, type SquadNodeType } from "@/canvas/types";
import type { SessionInfo } from "@/lib/ipc";
import {
  freePosition,
  registerChangeAppliers,
  useCanvasStore,
  visibleOrigin,
} from "./canvas-store";
import { useSessionsStore } from "./sessions-store";

// Lo que hace `Canvas` al cargarse.
registerChangeAppliers({ nodes: applyNodeChanges, edges: applyEdgeChanges });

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

  it("plegar deja solo la barra y abrir vuelve al marco de antes", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const open = onlySquad();
    useCanvasStore.getState().toggleSquad(open.id);
    const folded = onlySquad();
    expect(folded.data.collapsed).toEqual({ width: open.width, height: open.height });
    expect(folded.height).toBe(SQUAD_COLLAPSED_HEIGHT);
    expect(collapsedMembers(useCanvasStore.getState().nodes)).toEqual(new Set(["a", "b"]));
    useCanvasStore.getState().toggleSquad(open.id);
    const back = onlySquad();
    expect(back.data.collapsed).toBeUndefined();
    expect([back.width, back.height]).toEqual([open.width, open.height]);
  });

  it("ir a un nodo de un grupo plegado lo abre", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    useCanvasStore.getState().toggleSquad(onlySquad().id);
    useCanvasStore.getState().reveal("a");
    expect(onlySquad().data.collapsed).toBeUndefined();
  });

  it("desagrupar deja los nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    useCanvasStore.getState().ungroup(onlySquad().id);
    expect(squads()).toEqual([]);
    expect(useCanvasStore.getState().nodes).toHaveLength(3);
  });

  it("el marco queda quieto al mover un nodo adentro y crece solo si se sale", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const start = onlySquad();
    const move = (id: string, x: number, y: number) =>
      useCanvasStore.getState().onNodesChange([{ type: "position", id, position: { x, y } }]);

    // Adentro: el nodo cambia de lugar y el marco no se mueve ni se achica.
    move("a", 100, 0);
    expect(onlySquad().position).toEqual(start.position);
    expect(onlySquad().width).toBe(start.width);

    // Pasando el borde: el marco crece para seguir envolviéndolo.
    move("b", 600, 0);
    expect(onlySquad().position).toEqual(start.position);
    expect(onlySquad().width).toBe(800 + SQUAD_PAD * 2);
  });

  it("se cambia de tamaño a mano sin quedar más chico que sus nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const fit = onlySquad();
    const resize = (width: number, height: number) =>
      useCanvasStore.getState().onNodesChange([
        {
          type: "dimensions",
          id: fit.id,
          dimensions: { width, height },
          resizing: true,
          setAttributes: true,
        },
      ]);

    resize((fit.width ?? 0) + 200, (fit.height ?? 0) + 100);
    expect(onlySquad().width).toBe((fit.width ?? 0) + 200);
    expect(onlySquad().height).toBe((fit.height ?? 0) + 100);

    resize(10, 10);
    expect(onlySquad().width).toBe(fit.width);
    expect(onlySquad().height).toBe(fit.height);

    // Un arrastre manda muchos cambios: se deshace de una vez (los dos de arriba van seguidos).
    useCanvasStore.getState().undo();
    expect(onlySquad().width).toBe(fit.width);
    expect(onlySquad().height).toBe(fit.height);
  });

  it("agrandar desde la izquierda mueve el marco pero no sus nodos", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const fit = onlySquad();
    const resizeLeft = (dx: number) =>
      useCanvasStore.getState().onNodesChange([
        { type: "position", id: fit.id, position: { x: fit.position.x - dx, y: fit.position.y } },
        {
          type: "dimensions",
          id: fit.id,
          dimensions: { width: (fit.width ?? 0) + dx, height: fit.height ?? 0 },
          resizing: true,
          setAttributes: true,
        },
      ]);
    const nodeA = () => useCanvasStore.getState().nodes.find((n) => n.id === "a");

    resizeLeft(200);
    expect(onlySquad().position.x).toBe(fit.position.x - 200);
    expect(onlySquad().width).toBe((fit.width ?? 0) + 200);
    expect(nodeA()?.position).toEqual({ x: 0, y: 0 });

    // Achicar de más por la izquierda no deja a los nodos afuera.
    resizeLeft(-300);
    expect(onlySquad().position.x).toBe(fit.position.x);
    expect(nodeA()?.position).toEqual({ x: 0, y: 0 });
  });

  it("al soltar fuera, el grupo vuelve al marco que tenía al empezar", () => {
    select("a", "b");
    useCanvasStore.getState().groupSelection();
    const start = onlySquad();
    const frame = {
      id: start.id,
      ...start.position,
      width: start.width ?? 0,
      height: start.height ?? 0,
    };
    // Al pasar por el borde el marco creció…
    useCanvasStore
      .getState()
      .onNodesChange([{ type: "position", id: "b", position: { x: 900, y: 0 } }]);
    expect(onlySquad().width).toBeGreaterThan(start.width ?? 0);
    // …y al soltarlo fuera vuelve a su tamaño.
    useCanvasStore.getState().commitDrop(["b"], null, [frame]);
    expect(onlySquad().data.members).toEqual(["a"]);
    expect(onlySquad().width).toBe(start.width);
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

describe("borrar con conexiones", () => {
  it("un solo deshacer devuelve el nodo y sus conexiones", () => {
    const store = useCanvasStore.getState();
    store.connect("a", "b");
    const edgeId = useCanvasStore.getState().edges[0]?.id ?? "";
    // Así lo manda React Flow al apretar Supr: primero las conexiones, después el nodo.
    useCanvasStore.getState().onEdgesChange([{ type: "remove", id: edgeId }]);
    useCanvasStore.getState().onNodesChange([{ type: "remove", id: "a" }]);
    expect(useCanvasStore.getState().edges).toEqual([]);
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().nodes.some((n) => n.id === "a")).toBe(true);
    expect(useCanvasStore.getState().edges).toHaveLength(1);
  });
});

describe("terminales", () => {
  const session = (id: string): SessionInfo => ({
    id,
    title: id,
    cwd: "",
    cols: 100,
    rows: 30,
    exited: false,
    exitCode: null,
  });
  const closed: string[] = [];
  let next: (() => Promise<SessionInfo | null>) | null = null;
  const addSession = (info: SessionInfo) =>
    useSessionsStore.setState((s) => ({ sessions: [...s.sessions, info] }));

  beforeEach(() => {
    closed.length = 0;
    next = null;
    useCanvasStore.setState({ restored: false });
    useSessionsStore.setState({
      sessions: [],
      status: "ready",
      create: async () => {
        const info = next ? await next() : session("t1");
        if (info) addSession(info);
        return info;
      },
      close: async (id) => {
        closed.push(id);
        useSessionsStore.setState((s) => ({ sessions: s.sessions.filter((x) => x.id !== id) }));
      },
    });
  });

  it("la terminal nueva queda en su lugar, conectada, y deshacer la cierra", async () => {
    await useCanvasStore.getState().addNode("terminal", { x: 1000, y: 200 }, { from: "a" });
    const term = useCanvasStore.getState().nodes.find((n) => n.id === "t1");
    expect(term?.position).toEqual({ x: 1000, y: 200 });
    expect(useCanvasStore.getState().edges.map((e) => `${e.source}>${e.target}`)).toEqual(["a>t1"]);
    useCanvasStore.getState().undo();
    await Promise.resolve();
    expect(closed).toEqual(["t1"]);
    expect(useCanvasStore.getState().nodes.some((n) => n.id === "t1")).toBe(false);
    expect(useCanvasStore.getState().edges).toEqual([]);
  });

  it("una sesión abierta en otro lado no se lleva el lugar ni la conexión", async () => {
    let finish: (info: SessionInfo) => void = () => {};
    next = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const created = useCanvasStore
      .getState()
      .addNode("terminal", { x: 1000, y: 200 }, { from: "a" });
    addSession(session("ajena"));
    finish(session("mia"));
    await created;
    const { nodes, edges } = useCanvasStore.getState();
    expect(nodes.find((n) => n.id === "mia")?.position).toEqual({ x: 1000, y: 200 });
    expect(nodes.some((n) => n.id === "ajena")).toBe(true);
    expect(edges.map((e) => `${e.source}>${e.target}`)).toEqual(["a>mia"]);
  });

  it("deshacer no cierra una terminal abierta fuera del lienzo", () => {
    useCanvasStore.getState().connect("a", "b");
    addSession(session("ajena"));
    expect(useCanvasStore.getState().nodes.some((n) => n.id === "ajena")).toBe(true);
    useCanvasStore.getState().undo();
    expect(closed).toEqual([]);
    expect(useCanvasStore.getState().nodes.some((n) => n.id === "ajena")).toBe(true);
  });
});

describe("terminales que llegan de afuera", () => {
  it("caen donde se está mirando, no en el origen", () => {
    // Vista desplazada: la esquina visible es (2000, 1000) en coordenadas del lienzo.
    const origin = visibleOrigin({ x: -1000, y: -500, zoom: 0.5 });
    expect(origin).toEqual({ x: snap(2000 + 80), y: snap(1000 + 80) });
    const p = freePosition([], origin);
    expect(p).toEqual(origin);
  });

  it("sin vista guardada usan el origen", () => {
    expect(visibleOrigin(null)).toEqual({ x: 0, y: 0 });
  });

  it("no pisan un nodo que ya está en la vista", () => {
    const origin = { x: 0, y: 0 };
    const p = freePosition([note("a", 0, 0)], origin);
    expect(p).not.toEqual(origin);
  });
});

describe("terminales dormidas", () => {
  const info = (id: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
    id,
    title: id,
    cwd: "",
    cols: 100,
    rows: 30,
    exited: false,
    exitCode: null,
    ...extra,
  });
  const dormant = (id: string) =>
    info(id, { exited: true, dormant: true, conversation: "conv-1", agent: "claude" });
  const terminal = (id: string) => useCanvasStore.getState().nodes.find((n) => n.id === id);

  beforeEach(() => {
    useCanvasStore.setState({ restored: false, viewport: null });
    useSessionsStore.setState({ sessions: [], status: "ready", replacedBy: {} });
    // Una terminal viva conectada a la nota "a" y en un grupo con ella.
    useSessionsStore.setState({ sessions: [info("viejo")] });
    useCanvasStore.getState().connect("a", "viejo");
    select("a", "viejo");
    useCanvasStore.getState().groupSelection();
  });

  it("al reiniciar el daemon el nodo se queda, marcado como dormido", () => {
    const before = terminal("viejo")?.position;
    useSessionsStore.setState({ sessions: [dormant("viejo")] });
    const node = terminal("viejo");
    expect(node?.type === "terminal" && node.data.dormant).toBe(true);
    expect(node?.type === "terminal" && node.data.conversation).toBe("conv-1");
    expect(node?.position).toEqual(before);
    expect(useCanvasStore.getState().edges.map((e) => `${e.source}>${e.target}`)).toEqual([
      "a>viejo",
    ]);
    expect(onlySquad().data.members).toContain("viejo");
  });

  it("al reanudar, el nodo pasa a la sesión nueva sin duplicarse", () => {
    useSessionsStore.setState({ sessions: [dormant("viejo")] });
    const before = terminal("viejo")?.position;
    const count = useCanvasStore.getState().nodes.length;
    // Lo que hace `resume`: entra la nueva y sale la vieja en el mismo cambio.
    useSessionsStore.setState({
      sessions: [info("nuevo", { conversation: "conv-1" })],
      replacedBy: { viejo: "nuevo" },
    });
    const node = terminal("nuevo");
    expect(terminal("viejo")).toBeUndefined();
    expect(node?.position).toEqual(before);
    expect(node?.type === "terminal" && node.data.sessionId).toBe("nuevo");
    expect(node?.type === "terminal" && node.data.dormant).toBe(false);
    expect(useCanvasStore.getState().nodes).toHaveLength(count);
    expect(useCanvasStore.getState().edges.map((e) => `${e.source}>${e.target}`)).toEqual([
      "a>nuevo",
    ]);
    expect(onlySquad().data.members).toEqual(expect.arrayContaining(["a", "nuevo"]));
    expect(onlySquad().data.members).not.toContain("viejo");
  });

  it("deshacer después de reanudar no trae de vuelta la sesión vieja", () => {
    useSessionsStore.setState({ sessions: [dormant("viejo")] });
    useSessionsStore.setState({ sessions: [info("nuevo")], replacedBy: { viejo: "nuevo" } });
    useCanvasStore.getState().undo();
    expect(terminal("viejo")).toBeUndefined();
    expect(terminal("nuevo")).toBeDefined();
  });

  it("quitar una dormida (cerrar su sesión) quita el nodo", () => {
    useSessionsStore.setState({ sessions: [dormant("viejo")] });
    useSessionsStore.setState({ sessions: [] });
    expect(terminal("viejo")).toBeUndefined();
    expect(useCanvasStore.getState().edges).toEqual([]);
  });
});
