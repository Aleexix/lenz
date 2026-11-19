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
    expect(matches(press("t", "KeyT"), bindingFor({}, "newTerminal"))).toBe(true);
    expect(matches(press("t", "KeyT", { altKey: true }), bindingFor({}, "newTerminal"))).toBe(
      false,
    );
  });

  it("usa la combinación del usuario si la cambió", () => {
    const custom = parseShortcuts({ group: { mod: true, key: "g" }, nada: { key: "x" } });
    expect(custom).toEqual({ group: { mod: true, shift: false, alt: false, key: "g" } });
    expect(matches(press("g", "KeyG"), bindingFor(custom, "group"))).toBe(false);
    expect(matches(press("g", "KeyG", { ctrlKey: true }), bindingFor(custom, "group"))).toBe(true);
  });

  it("explica por qué no se puede usar una combinación", () => {
    const k = (key: string, code: string, mods = {}) =>
      bindingFromEvent(press(key, code, mods)) as NonNullable<ReturnType<typeof bindingFromEvent>>;
    expect(bindingProblem({}, "viewCanvas", k("p", "KeyP"))).toBe("needsModifier");
    expect(bindingProblem({}, "group", k("c", "KeyC", { ctrlKey: true }))).toBe("reserved");
    expect(bindingProblem({}, "group", k("t", "KeyT"))).toEqual({ takenBy: "newTerminal" });
    expect(bindingProblem({}, "group", k("j", "KeyJ"))).toBeNull();
    expect(bindingProblem({}, "viewCanvas", k("j", "KeyJ", { altKey: true }))).toBeNull();
    // En la vista Terminal una tecla sin modificador es de lo que se escribe.
    expect(bindingProblem({}, "terminalExplorer", k("j", "KeyJ"))).toBe("needsModifier");
  });

  it("los atajos de la vista Terminal dejan Ctrl+T/W a los programas (Windows)", () => {
    const t = (mods: Partial<Record<string, boolean>>) => press("t", "KeyT", mods);
    expect(matches(t({ ctrlKey: true }), bindingFor({}, "terminalNew"))).toBe(false);
    expect(matches(t({ ctrlKey: true, shiftKey: true }), bindingFor({}, "terminalNew"))).toBe(true);
    const tab = (mods: Partial<Record<string, boolean>>) => press("Tab", "Tab", mods);
    expect(matches(tab({ ctrlKey: true }), bindingFor({}, "terminalNext"))).toBe(true);
    expect(
      matches(tab({ ctrlKey: true, shiftKey: true }), bindingFor({}, "terminalPrevious")),
    ).toBe(true);
  });
});
