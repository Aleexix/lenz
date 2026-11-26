import { describe, expect, it } from "vitest";
import {
  addToCluster,
  emptyGroups,
  newCluster,
  splitWithTab,
  syncSessions,
  toggleCluster,
} from "./tab-groups";
import { parseWorkspace, serializeWorkspace } from "./workspace-persistence";

describe("vista Terminal guardada", () => {
  it("vuelve igual: paneles, orden, grupos y foco", () => {
    let s = syncSessions(emptyGroups(), ["a", "b", "c", "d"]);
    s = splitWithTab(s, "d", "g0", "right");
    s = newCluster(s, "a");
    s = addToCluster(s, "c", "c2");
    s = toggleCluster(s, "c2");
    expect(parseWorkspace(serializeWorkspace(s))).toEqual(s);
  });

  it("descarta lo que no es un documento válido", () => {
    expect(parseWorkspace("no es json")).toBeNull();
    expect(parseWorkspace(JSON.stringify({ version: 99 }))).toBeNull();
    const s = syncSessions(emptyGroups(), ["a"]);
    const doc = JSON.parse(serializeWorkspace(s));
    // Un panel del árbol sin su grupo.
    expect(parseWorkspace(JSON.stringify({ ...doc, groups: {} }))).toBeNull();
    // La misma sesión en dos paneles.
    const twice = {
      ...doc,
      layout: {
        kind: "split",
        dir: "row",
        ratio: 0.5,
        a: { kind: "leaf", id: "g0" },
        b: { kind: "leaf", id: "g1" },
      },
      groups: { g0: { tabs: ["a"], active: "a" }, g1: { tabs: ["a"], active: "a" } },
    };
    expect(parseWorkspace(JSON.stringify(twice))).toBeNull();
  });

  it("arregla lo que se puede: grupos sin color válido, foco perdido y `seq` atrasado", () => {
    const doc = {
      version: 1,
      groups: { g4: { tabs: ["a", "b"], active: "zzz" } },
      clusters: { c1: { name: "x", color: "fucsia", collapsed: false } },
      clusterOf: { a: "c1" },
      layout: { kind: "leaf", id: "g4" },
      focus: "g9",
      seq: 1,
    };
    const s = parseWorkspace(JSON.stringify(doc));
    expect(s?.groups.g4).toEqual({ tabs: ["a", "b"], active: "a" });
    expect(s?.clusters).toEqual({});
    expect(s?.clusterOf).toEqual({});
    expect(s?.focus).toBe("g4");
    expect(s?.seq).toBe(5);
  });
});
