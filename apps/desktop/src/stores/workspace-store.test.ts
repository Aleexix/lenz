import { beforeEach, describe, expect, it } from "vitest";
import { dropOnPane, leaf, leaves } from "@/terminal/pane-layout";
import { useWorkspaceStore } from "./workspace-store";

const state = () => useWorkspaceStore.getState();

describe("pestañas de la vista Terminal", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({ tabs: [], activeSessionId: null, layout: null });
  });

  it("suma las sesiones nuevas al final sin cambiar el orden elegido", () => {
    state().syncTabs(["a", "b", "c"]);
    state().moveTab("c", 0);
    expect(state().tabs).toEqual(["c", "a", "b"]);
    state().syncTabs(["a", "b", "c", "d"]);
    expect(state().tabs).toEqual(["c", "a", "b", "d"]);
  });

  it("sin pestaña activa elige la última", () => {
    state().syncTabs(["a", "b"]);
    expect(state().activeSessionId).toBe("b");
  });

  it("al cerrarse la activa pasa a la vecina", () => {
    state().syncTabs(["a", "b", "c"]);
    state().setActiveSession("b");
    state().syncTabs(["a", "c"]);
    expect(state().activeSessionId).toBe("c");
    state().syncTabs(["a"]);
    expect(state().activeSessionId).toBe("a");
    state().syncTabs([]);
    expect(state().activeSessionId).toBeNull();
  });

  it("mueve una pestaña hacia adelante y hacia atrás", () => {
    state().syncTabs(["a", "b", "c", "d"]);
    state().moveTab("a", 3);
    expect(state().tabs).toEqual(["b", "c", "a", "d"]);
    state().moveTab("d", 0);
    expect(state().tabs).toEqual(["d", "b", "c", "a"]);
    state().moveTab("b", 4);
    expect(state().tabs).toEqual(["d", "c", "a", "b"]);
  });

  it("saca de la vista dividida las sesiones que terminan", () => {
    state().syncTabs(["a", "b", "c"]);
    const two = dropOnPane(leaf("a"), "a", "b", "right");
    state().setLayout(dropOnPane(two, "b", "c", "bottom"));
    state().syncTabs(["a", "b"]);
    const layout = state().layout;
    expect(layout && leaves(layout)).toEqual(["a", "b"]);
    // Con un solo panel ya no es vista dividida.
    state().syncTabs(["a"]);
    expect(state().layout).toBeNull();
  });
});
