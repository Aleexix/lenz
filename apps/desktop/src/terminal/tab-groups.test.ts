import { describe, expect, it } from "vitest";
import {
  addToCluster,
  cycleTab,
  emptyGroups,
  moveTab,
  newCluster,
  removeFromCluster,
  selectTab,
  splitWithTab,
  syncSessions,
  type TabGroups,
  toggleCluster,
  ungroup,
  updateCluster,
} from "./tab-groups";

const withTabs = (ids: string[]) => syncSessions(emptyGroups(), ids);
const tabs = (s: TabGroups, pane = "g0") => s.groups[pane]?.tabs;
const active = (s: TabGroups, pane = "g0") => s.groups[pane]?.active;

describe("grupos de pestañas del navegador", () => {
  it("crea un grupo con el primer color libre y lo deja vacío de nombre", () => {
    let s = newCluster(withTabs(["a", "b"]), "a");
    s = newCluster(s, "b");
    expect(Object.values(s.clusters).map((c) => [c.name, c.color])).toEqual([
      ["", "blue"],
      ["", "red"],
    ]);
    expect(s.clusterOf).toEqual({ a: "c1", b: "c2" });
  });

  it("al agregar al grupo, la pestaña queda seguida de las del grupo", () => {
    let s = newCluster(withTabs(["a", "b", "c", "d"]), "a");
    s = addToCluster(s, "d", "c1");
    expect(tabs(s)).toEqual(["a", "d", "b", "c"]);
    expect(s.clusterOf.d).toBe("c1");
  });

  it("una pestaña nueva en medio de otro grupo saca al grupo entero a la izquierda", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = addToCluster(s, "b", "c1");
    s = addToCluster(s, "c", "c1");
    s = newCluster(s, "b");
    expect(tabs(s)).toEqual(["a", "c", "b"]);
    expect(s.clusterOf).toEqual({ a: "c1", c: "c1", b: "c2" });
  });

  it("quitar del grupo la deja a la derecha del grupo", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = addToCluster(s, "b", "c1");
    s = removeFromCluster(s, "a");
    expect(tabs(s)).toEqual(["b", "a", "c"]);
    expect(s.clusterOf).toEqual({ b: "c1" });
  });

  it("arrastrar una pestaña entre dos del grupo la mete; sacarla del borde la saca", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = addToCluster(s, "b", "c1");
    s = moveTab(s, "c", "g0", 1);
    expect(tabs(s)).toEqual(["a", "c", "b"]);
    expect(s.clusterOf.c).toBe("c1");
    s = moveTab(s, "a", "g0", 3);
    expect(tabs(s)).toEqual(["c", "b", "a"]);
    expect(s.clusterOf.a).toBe("c1");
  });

  it("una pestaña sola en su grupo se lleva el grupo al moverse", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = moveTab(s, "a", "g0", 3);
    expect(tabs(s)).toEqual(["b", "c", "a"]);
    expect(s.clusterOf.a).toBe("c1");
  });

  it("al dividir, la pestaña que sale de un grupo con más pestañas lo deja", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = addToCluster(s, "b", "c1");
    s = splitWithTab(s, "b", "g0", "right");
    expect(s.clusterOf).toEqual({ a: "c1" });
  });

  it("contraer pasa la activa a la de fuera del grupo y elegir una del grupo lo expande", () => {
    let s = newCluster(withTabs(["a", "b", "c"]), "a");
    s = addToCluster(s, "b", "c1");
    s = selectTab(s, "b");
    s = toggleCluster(s, "c1");
    expect(s.clusters.c1?.collapsed).toBe(true);
    expect(active(s)).toBe("c");
    expect(cycleTab(s, 1)).toBe(s);
    s = selectTab(s, "a");
    expect(s.clusters.c1?.collapsed).toBe(false);
  });

  it("al cerrar la activa, no pasa a una de un grupo contraído", () => {
    // [x] [a b contraído] [y]: al cerrar y, la vecina a la vista es x, no b.
    let s = newCluster(withTabs(["x", "a", "b", "y"]), "a");
    s = addToCluster(s, "b", "c1");
    s = toggleCluster(selectTab(s, "y"), "c1");
    s = syncSessions(s, ["x", "a", "b"]);
    expect(active(s)).toBe("x");
    expect(s.clusters.c1?.collapsed).toBe(true);
    // Si solo quedan pestañas del grupo contraído, sigue contraído y la activa es una de ellas.
    s = syncSessions(s, ["a", "b"]);
    expect(s.clusters.c1?.collapsed).toBe(true);
    expect(active(s)).toBe("a");
  });

  it("se contrae aunque todas las pestañas del panel estén en el grupo", () => {
    let s = newCluster(withTabs(["a", "b"]), "a");
    s = addToCluster(s, "b", "c1");
    s = selectTab(s, "b");
    s = toggleCluster(s, "c1");
    expect(s.clusters.c1?.collapsed).toBe(true);
    expect(active(s)).toBe("b");
    s = toggleCluster(s, "c1");
    expect(s.clusters.c1?.collapsed).toBe(false);
  });

  it("al cerrarse sus pestañas, el grupo desaparece", () => {
    let s = newCluster(withTabs(["a", "b"]), "a");
    s = syncSessions(s, ["b"]);
    expect(s.clusters).toEqual({});
    expect(s.clusterOf).toEqual({});
  });

  it("cambia el nombre y el color, y desagrupa sin mover las pestañas", () => {
    let s = newCluster(withTabs(["a", "b"]), "b");
    s = updateCluster(s, "c1", { name: "API", color: "green" });
    expect(s.clusters.c1).toEqual({ name: "API", color: "green", collapsed: false });
    s = ungroup(s, "c1");
    expect(s.clusters).toEqual({});
    expect(tabs(s)).toEqual(["a", "b"]);
  });
});
