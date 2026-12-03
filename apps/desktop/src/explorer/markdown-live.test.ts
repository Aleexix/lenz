import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { isTaskBox, taskChanges } from "./markdown-live";

/** El texto después de aplicar los cambios de Mod+L con el cursor en `at` (o la selección). */
function toggle(doc: string, from: number, to = from): string {
  const state = EditorState.create({ doc, selection: EditorSelection.single(from, to) });
  return state.update({ changes: taskChanges(state) }).state.doc.toString();
}

describe("casillas de tareas", () => {
  it("reconoce la casilla marcada y sin marcar", () => {
    expect(isTaskBox("[ ]")).toBe(true);
    expect(isTaskBox("[x]")).toBe(true);
    expect(isTaskBox("[X]")).toBe(true);
    expect(isTaskBox("[-]")).toBe(false);
    expect(isTaskBox(" ]")).toBe(false);
  });

  it("Mod+L marca y desmarca una tarea", () => {
    expect(toggle("- [ ] comprar pan", 8)).toBe("- [x] comprar pan");
    expect(toggle("- [x] comprar pan", 8)).toBe("- [ ] comprar pan");
    expect(toggle("  * [ ] anidada", 10)).toBe("  * [x] anidada");
  });

  it("Mod+L convierte en tarea una línea o una viñeta", () => {
    expect(toggle("comprar pan", 3)).toBe("- [ ] comprar pan");
    expect(toggle("  comprar pan", 5)).toBe("  - [ ] comprar pan");
    expect(toggle("- comprar pan", 5)).toBe("- [ ] comprar pan");
  });

  it("con varias líneas elegidas, cambia cada una", () => {
    expect(toggle("uno\n- [ ] dos", 0, 12)).toBe("- [ ] uno\n- [x] dos");
  });
});
