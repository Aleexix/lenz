import { describe, expect, it } from "vitest";
import { emptyTask, type TaskNodeData } from "../types";
import { allTags, groupTasks, shownOnCanvas, type TaskRow, taskState } from "./task-list";

const task = (id: string, patch: Partial<TaskNodeData>): TaskRow => ({
  id,
  data: { ...emptyTask(id.toUpperCase()), ...patch },
});
const item = (done: boolean) => ({ id: Math.random().toString(36), text: "x", done });

describe("lista de tareas del lienzo", () => {
  it("deduce el estado de las subtareas", () => {
    expect(taskState({ items: [] })).toBe("todo");
    expect(taskState({ items: [item(false), item(false)] })).toBe("todo");
    expect(taskState({ items: [item(true), item(false)] })).toBe("doing");
    expect(taskState({ items: [item(true), item(true)] })).toBe("done");
  });

  it("filtra por prioridad y etiqueta, y ordena por prioridad y código", () => {
    const tasks = [
      task("lnz-10", { priority: "low", tags: ["ui"] }),
      task("lnz-2", { priority: "high", tags: ["ui", "bug"] }),
      task("lnz-3", { priority: "high" }),
      task("lnz-4", { priority: "medium", items: [item(true)], tags: ["bug"] }),
    ];
    const all = groupTasks(tasks, { priority: null, tag: null });
    expect(all.todo.map((t) => t.id)).toEqual(["lnz-2", "lnz-3", "lnz-10"]);
    expect(all.done.map((t) => t.id)).toEqual(["lnz-4"]);
    const ui = groupTasks(tasks, { priority: null, tag: "ui" });
    expect(ui.todo.map((t) => t.id)).toEqual(["lnz-2", "lnz-10"]);
    const high = groupTasks(tasks, { priority: "high", tag: "bug" });
    expect(high.todo.map((t) => t.id)).toEqual(["lnz-2"]);
    expect(allTags(tasks)).toEqual(["bug", "ui"]);
  });

  it("oculta en el lienzo las terminadas, las de laboratorio y las solo del tablero", () => {
    const base = { ...emptyTask("LNZ-1") };
    const done = ["done"];
    const lab = ["lab"];
    expect(shownOnCanvas(base, done, lab)).toBe(true);
    expect(shownOnCanvas({ ...base, status: "done" }, done, lab)).toBe(false);
    expect(shownOnCanvas({ ...base, status: "lab" }, done, lab)).toBe(false);
    expect(shownOnCanvas({ ...base, onCanvas: false }, done, lab)).toBe(false);
    // Con un agente lanzado desde el tablero se ve igual, esté donde esté.
    expect(shownOnCanvas({ ...base, status: "lab", onCanvas: true }, done, lab)).toBe(true);
    expect(shownOnCanvas({ ...base, status: "done", onCanvas: true }, done, lab)).toBe(true);
  });
});
