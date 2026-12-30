import { describe, expect, it } from "vitest";
import {
  bindingFor,
  bindingFromEvent,
  bindingProblem,
  eventKey,
  matches,
  parseShortcuts,
} from "./shortcuts";

// Los tests corren fuera de macOS: Mod = Ctrl.
const press = (key: string, code: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("atajos", () => {
  it("normaliza la tecla por su posición física", () => {
    expect(eventKey(press("Z", "KeyZ"))).toBe("z");
    expect(eventKey(press("!", "Digit1"))).toBe("1");
    expect(eventKey(press(",", "Comma"))).toBe(",");
    expect(eventKey(press("Shift", "ShiftLeft"))).toBeNull();
  });

  it("reconoce la combinación exacta", () => {
    const redo = bindingFor({}, "redo");
    expect(matches(press("Z", "KeyZ", { ctrlKey: true, shiftKey: true }), redo)).toBe(true);
    expect(matches(press("z", "KeyZ", { ctrlKey: true }), redo)).toBe(false);
    const notes = bindingFor({}, "notesNew");
    expect(matches(press("n", "KeyN", { ctrlKey: true }), notes)).toBe(true);
    expect(matches(press("n", "KeyN", { ctrlKey: true, altKey: true }), notes)).toBe(false);
  });

  it("usa la combinación del usuario si la cambió", () => {
    const custom = parseShortcuts({ undo: { mod: true, alt: true, key: "u" }, nada: { key: "x" } });
    expect(custom).toEqual({ undo: { mod: true, shift: false, alt: true, key: "u" } });
    expect(matches(press("z", "KeyZ", { ctrlKey: true }), bindingFor(custom, "undo"))).toBe(false);
    expect(
      matches(press("u", "KeyU", { ctrlKey: true, altKey: true }), bindingFor(custom, "undo")),
    ).toBe(true);
  });

  it("explica por qué no se puede usar una combinación", () => {
    const k = (key: string, code: string, mods = {}) =>
      bindingFromEvent(press(key, code, mods)) as NonNullable<ReturnType<typeof bindingFromEvent>>;
    expect(bindingProblem({}, "viewCanvas", k("p", "KeyP"))).toBe("needsModifier");
    expect(bindingProblem({}, "undo", k("c", "KeyC", { ctrlKey: true }))).toBe("reserved");
    expect(bindingProblem({}, "undo", k("z", "KeyZ", { ctrlKey: true, shiftKey: true }))).toEqual({
      takenBy: "redo",
    });
    expect(bindingProblem({}, "undo", k("j", "KeyJ"))).toBeNull();
    expect(bindingProblem({}, "viewCanvas", k("j", "KeyJ", { altKey: true }))).toBeNull();
    // En el Chat una tecla sin modificador es de lo que se escribe.
    expect(bindingProblem({}, "chatFind", k("j", "KeyJ"))).toBe("needsModifier");
  });
});
