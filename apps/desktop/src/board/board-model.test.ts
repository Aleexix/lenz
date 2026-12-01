import { describe, expect, it } from "vitest";
import { emptyTask, type TaskNodeData } from "@/canvas/types";
import { DEFAULT_BOARD_COLUMNS } from "@/settings/persistence";
import {
  cleanPrompt,
  columnOf,
  groupByColumn,
  isArchived,
  laneOf,
  NO_AGENT,
  newColumnId,
  taskPrompt,
  workArgs,
} from "./board-model";

const task = (patch: Partial<TaskNodeData>): TaskNodeData => ({ ...emptyTask("LNZ-1"), ...patch });
const item = (text: string, done: boolean) => ({ id: text, text, done });

describe("tablero", () => {
  it("pone cada tarea en su columna, o según sus subtareas", () => {
    const cols = DEFAULT_BOARD_COLUMNS;
    expect(columnOf(task({ status: "review" }), cols)).toBe("review");
    expect(columnOf(task({ status: "borrada" }), cols)).toBe("todo");
    expect(columnOf(task({}), cols)).toBe("todo");
    expect(columnOf(task({ items: [item("a", true), item("b", false)] }), cols)).toBe("doing");
    expect(columnOf(task({ items: [item("a", true)] }), cols)).toBe("done");
    expect(columnOf(task({}), [{ id: "x", name: "Ideas" }])).toBe("x");
  });

  it("archiva lo terminado hace más de 7 días", () => {
    const now = 100 * 24 * 60 * 60 * 1000;
    expect(isArchived(task({ doneAt: now - 8 * 24 * 60 * 60 * 1000 }), now)).toBe(true);
    expect(isArchived(task({ doneAt: now - 6 * 24 * 60 * 60 * 1000 }), now)).toBe(false);
    expect(isArchived(task({}), now)).toBe(false);
  });

  it("pone cada tarea en el carril de su agente", () => {
    const lanes = [
      { id: "claude", provider: "claude" },
      { id: "codex", provider: "codex" },
      { id: NO_AGENT, provider: null },
    ];
    expect(laneOf(task({ agent: "codex" }), "claude", lanes)).toBe("codex");
    expect(laneOf(task({}), "claude", lanes)).toBe("claude");
    expect(laneOf(task({ agent: "" }), "claude", lanes)).toBe(NO_AGENT);
    expect(laneOf(task({ agent: "borrado" }), null, lanes)).toBe(NO_AGENT);
  });

  it("filtra y ordena por prioridad", () => {
    const cards = [
      { id: "1", data: task({ code: "LNZ-2", priority: "low", tags: ["web"] }) },
      { id: "2", data: task({ code: "LNZ-3", priority: "high", title: "Login" }) },
      { id: "3", data: task({ code: "LNZ-1", priority: "high", status: "done" }) },
    ];
    const all = groupByColumn(cards, DEFAULT_BOARD_COLUMNS);
    expect(all.todo?.map((c) => c.id)).toEqual(["2", "1"]);
    expect(all.done?.map((c) => c.id)).toEqual(["3"]);
    const web = groupByColumn(cards, DEFAULT_BOARD_COLUMNS, {
      query: "",
      priority: null,
      tag: "web",
    });
    expect(web.todo?.map((c) => c.id)).toEqual(["1"]);
    const search = groupByColumn(cards, DEFAULT_BOARD_COLUMNS, {
      query: "log",
      priority: null,
      tag: null,
    });
    expect(search.todo?.map((c) => c.id)).toEqual(["2"]);
  });

  it("arma el prompt en una línea y sin caracteres de la shell", () => {
    const prompt = taskPrompt(
      task({
        code: "LNZ-9",
        title: 'Página de "precios"',
        description: "Tres planes\ncon & sin IVA",
        items: [item("Diseño", true), item("Tabla", false), item("Botón", false)],
      }),
      { task: (c, t) => `Trabaja en ${c}: ${t}.`, steps: (l) => `Falta: ${l}.` },
    );
    expect(prompt).toBe(
      "Trabaja en LNZ-9: Página de precios. Tres planes con sin IVA Falta: Tabla; Botón.",
    );
    expect(cleanPrompt("a | b > c")).toBe("a b c");
    expect(newColumnId([{ id: "col-1", name: "" }], 1)).toBe("col-1x");
  });

  it("lanza el agente con el modelo y el modo elegidos", () => {
    expect(workArgs("claude", "opus", "do")).toEqual(["--model", "opus"]);
    expect(workArgs("claude", "", "review")).toEqual(["--permission-mode", "plan"]);
    expect(workArgs("codex", "gpt-5 & x", "plan")).toEqual([
      "-m",
      "gpt-5x",
      "--sandbox",
      "read-only",
    ]);
    expect(workArgs("antigravity", "x", "review")).toEqual([]);
    expect(workArgs("claude", "sonnet", "custom")).toEqual(["--model", "sonnet"]);
  });

  it("cierra el prompt con lo que se espera del agente", () => {
    const prompt = taskPrompt(task({ code: "LNZ-2", title: "Login" }), {
      task: (code, title) => `Revisa ${code}: ${title}.`,
      steps: (list) => list,
      close: "No cambies nada.",
    });
    expect(prompt).toBe("Revisa LNZ-2: Login. No cambies nada.");
  });
});
