import { describe, expect, it } from "vitest";
import type { PlanItem, SessionInfo } from "@/lib/ipc";
import { applyAgentPlans, mergePlan } from "./agent-plan";
import { emptyTask, type FlowEdge, type LenzNode, type TaskItem } from "./types";

const step = (id: string, status: PlanItem["status"] = "pending", text = id): PlanItem => ({
  id,
  text,
  status,
});
const manual: TaskItem = { id: "m", text: "A mano", done: false };

describe("mergePlan", () => {
  it("agrega los pasos como checks y marca los terminados, sin tocar los de a mano", () => {
    const applied = new Map<string, string>();
    let items = mergePlan([manual], [step("c:1"), step("c:2")], "t", applied);
    expect(items.map((i) => [i.text, i.done, i.plan])).toEqual([
      ["A mano", false, undefined],
      ["c:1", false, "c:1"],
      ["c:2", false, "c:2"],
    ]);
    items = mergePlan(items, [step("c:1", "completed"), step("c:2", "inProgress")], "t", applied);
    expect(items.map((i) => i.done)).toEqual([false, true, false]);
  });

  it("quita el check de un paso borrado", () => {
    const applied = new Map<string, string>();
    const items = mergePlan([], [step("c:1"), step("c:2")], "t", applied);
    expect(mergePlan(items, [step("c:1", "deleted"), step("c:2")], "t", applied)).toHaveLength(1);
  });

  it("no revive un check que el usuario borró si el paso no cambió", () => {
    const applied = new Map<string, string>();
    const plan = [step("c:1")];
    expect(mergePlan([], plan, "t", applied)).toHaveLength(1);
    // El usuario lo borra; el siguiente aviso trae el mismo plan.
    expect(mergePlan([], plan, "t", applied)).toEqual([]);
    // Si el agente lo termina, vuelve, ya marcado.
    expect(mergePlan([], [step("c:1", "completed")], "t", applied)).toMatchObject([{ done: true }]);
  });
});

describe("applyAgentPlans", () => {
  const task = (id: string): LenzNode => ({
    id,
    type: "task",
    position: { x: 0, y: 0 },
    data: emptyTask("LNZ-1"),
  });
  const terminal: LenzNode = {
    id: "s1",
    type: "terminal",
    position: { x: 0, y: 0 },
    data: { title: "claude", sessionId: "s1", exited: false, exitCode: null },
  };
  const edge = (source: string, target: string): FlowEdge => ({
    id: `${source}-${target}`,
    source,
    target,
  });
  const session = (plan: PlanItem[]): SessionInfo => ({
    id: "s1",
    title: "claude",
    cwd: "",
    cols: 80,
    rows: 24,
    exited: false,
    exitCode: null,
    plan,
  });

  it("llena la tarea conectada (en cualquier sentido) y deja las demás", () => {
    const nodes = [terminal, task("a"), task("b"), task("c")];
    const edges = [edge("s1", "a"), edge("b", "s1")];
    const out = applyAgentPlans(nodes, edges, [session([step("c:1")])], new Map());
    const items = (id: string) => {
      const n = out.find((x) => x.id === id);
      return n?.type === "task" ? n.data.items.length : -1;
    };
    expect([items("a"), items("b"), items("c")]).toEqual([1, 1, 0]);
  });

  it("deja la tarea fija en el lienzo aunque el agente la complete", () => {
    const out = applyAgentPlans(
      [terminal, task("a")],
      [edge("s1", "a")],
      [session([step("c:1", "completed")])],
      new Map(),
    );
    const done = out.find((x) => x.id === "a");
    expect(done?.type === "task" && done.data.onCanvas).toBe(true);
  });

  it("devuelve los mismos nodos si no hay nada que cambiar", () => {
    const nodes = [terminal, task("a")];
    expect(applyAgentPlans(nodes, [edge("s1", "a")], [session([])], new Map())).toBe(nodes);
    const applied = new Map<string, string>();
    const once = applyAgentPlans(nodes, [edge("s1", "a")], [session([step("c:1")])], applied);
    expect(applyAgentPlans(once, [edge("s1", "a")], [session([step("c:1")])], applied)).toBe(once);
  });
});
