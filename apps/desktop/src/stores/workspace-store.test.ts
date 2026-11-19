import { beforeEach, describe, expect, it } from "vitest";
import { leaves } from "@/terminal/pane-layout";
import { activeSession, emptyGroups } from "@/terminal/tab-groups";
import { useWorkspaceStore } from "./workspace-store";

const state = () => useWorkspaceStore.getState();
const tabsOf = (groupId: string) => state().groups[groupId]?.tabs;

describe("pestañas de la vista Terminal", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      ...emptyGroups(),
      providers: {},
      project: "",
      byProject: {},
      assigned: {},
    });
  });

  it("suma las sesiones nuevas al final del grupo con el foco, sin cambiar el orden elegido", () => {
    state().syncTabs(["a", "b", "c"]);
    state().moveTab("c", "g0", 0);
    expect(tabsOf("g0")).toEqual(["c", "a", "b"]);
    state().syncTabs(["a", "b", "c", "d"]);
    expect(tabsOf("g0")).toEqual(["c", "a", "b", "d"]);
  });

  it("al cerrarse la activa pasa a la vecina", () => {
    state().syncTabs(["a", "b", "c"]);
    state().selectTab("b");
    state().syncTabs(["a", "c"]);
    expect(activeSession(state())).toBe("c");
    state().syncTabs(["a"]);
    expect(activeSession(state())).toBe("a");
    state().syncTabs([]);
    expect(activeSession(state())).toBeNull();
  });

  it("mueve una pestaña hacia adelante y hacia atrás", () => {
    state().syncTabs(["a", "b", "c", "d"]);
    state().moveTab("a", "g0", 3);
    expect(tabsOf("g0")).toEqual(["b", "c", "a", "d"]);
    state().moveTab("d", "g0", 0);
    expect(tabsOf("g0")).toEqual(["d", "b", "c", "a"]);
    state().moveTab("b", "g0", 4);
    expect(tabsOf("g0")).toEqual(["d", "c", "a", "b"]);
  });

  it("dividir crea un grupo con la pestaña, y las nuevas se abren en el grupo con el foco", () => {
    state().syncTabs(["a", "b"]);
    state().splitWithTab("b", "g0", "right");
    expect(leaves(state().layout)).toEqual(["g0", "g1"]);
    expect(tabsOf("g0")).toEqual(["a"]);
    expect(tabsOf("g1")).toEqual(["b"]);
    expect(state().focus).toBe("g1");
    state().syncTabs(["a", "b", "c"]);
    expect(tabsOf("g1")).toEqual(["b", "c"]);
  });

  it("no divide un grupo con una sola pestaña sobre sí mismo", () => {
    state().syncTabs(["a"]);
    state().splitWithTab("a", "g0", "right");
    expect(leaves(state().layout)).toEqual(["g0"]);
  });

  it("un grupo que se queda sin pestañas sale de la vista dividida", () => {
    state().syncTabs(["a", "b"]);
    state().splitWithTab("b", "g0", "bottom");
    state().syncTabs(["a"]);
    expect(leaves(state().layout)).toEqual(["g0"]);
    expect(state().focus).toBe("g0");
  });

  it("unir un grupo pasa sus pestañas al vecino sin cerrarlas", () => {
    state().syncTabs(["a", "b", "c"]);
    state().splitWithTab("c", "g0", "right");
    state().mergeGroup("g1");
    expect(leaves(state().layout)).toEqual(["g0"]);
    expect(tabsOf("g0")).toEqual(["a", "b", "c"]);
    expect(activeSession(state())).toBe("c");
  });

  it("recorre las pestañas del grupo con el foco", () => {
    state().syncTabs(["a", "b", "c"]);
    state().selectTab("c");
    state().cycleTab(1);
    expect(activeSession(state())).toBe("a");
    state().cycleTab(-1);
    expect(activeSession(state())).toBe("c");
  });

  it("cambiar de proyecto no olvida el agente de las sesiones de los otros proyectos", () => {
    state().syncTabs(["a"]);
    state().setProvider("a", "claude");
    state().switchProject("p-2");
    state().syncTabs(["b"]);
    expect(state().providers.a).toBe("claude");
    state().switchProject("");
    expect(state().groups.g0?.tabs).toEqual(["a"]);
    // Solo cuando la sesión deja de existir.
    state().forget(["b"]);
    expect(state().providers.a).toBeUndefined();
  });
});
