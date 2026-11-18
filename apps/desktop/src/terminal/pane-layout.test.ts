import { describe, expect, it } from "vitest";
import {
  dropOnPane,
  leaf,
  leaves,
  type PaneNode,
  paneRects,
  removePane,
  setRatio,
  splitters,
  zoneAt,
} from "./pane-layout";

const split = (
  tree: PaneNode,
  target: string,
  dragged: string,
  zone: Parameters<typeof dropOnPane>[3],
) => dropOnPane(tree, target, dragged, zone);

describe("dropOnPane", () => {
  it("divide en 2, 3 y 4 paneles según la zona", () => {
    let tree = leaf("a");
    tree = split(tree, "a", "b", "right");
    expect(leaves(tree)).toEqual(["a", "b"]);
    tree = split(tree, "b", "c", "bottom");
    expect(leaves(tree)).toEqual(["a", "b", "c"]);
    tree = split(tree, "a", "d", "top");
    expect(leaves(tree)).toEqual(["d", "a", "b", "c"]);
  });

  it("no pasa de 4 paneles", () => {
    let tree = leaf("a");
    for (const id of ["b", "c", "d"]) tree = split(tree, "a", id, "left");
    expect(split(tree, "a", "e", "left")).toBe(tree);
  });

  it("mueve un panel que ya estaba en la vista", () => {
    const tree = split(split(leaf("a"), "a", "b", "right"), "b", "c", "right");
    const moved = split(tree, "a", "c", "bottom");
    expect(leaves(moved)).toEqual(["a", "c", "b"]);
  });

  it("al centro intercambia las sesiones", () => {
    const tree = split(leaf("a"), "a", "b", "right");
    expect(leaves(split(tree, "a", "b", "center"))).toEqual(["b", "a"]);
    expect(leaves(split(tree, "a", "z", "center"))).toEqual(["z", "b"]);
  });
});

describe("removePane", () => {
  it("el hermano ocupa el lugar", () => {
    const tree = split(split(leaf("a"), "a", "b", "right"), "b", "c", "bottom");
    expect(leaves(removePane(tree, "b") as PaneNode)).toEqual(["a", "c"]);
    expect(removePane(leaf("a"), "a")).toBeNull();
  });
});

describe("paneRects y splitters", () => {
  it("reparte el espacio", () => {
    const tree = split(leaf("a"), "a", "b", "right");
    const rects = paneRects(tree);
    expect(rects.get("a")).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(rects.get("b")).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(splitters(tree)).toHaveLength(1);
  });

  it("setRatio mueve el separador sin dejar paneles mínimos", () => {
    const tree = split(leaf("a"), "a", "b", "right");
    expect(paneRects(setRatio(tree, [], 0.7)).get("a")?.w).toBeCloseTo(0.7);
    expect(paneRects(setRatio(tree, [], 0.01)).get("a")?.w).toBeCloseTo(0.15);
  });
});

describe("zoneAt", () => {
  it("bordes y centro", () => {
    expect(zoneAt(0.05, 0.5)).toBe("left");
    expect(zoneAt(0.95, 0.5)).toBe("right");
    expect(zoneAt(0.5, 0.1)).toBe("top");
    expect(zoneAt(0.5, 0.9)).toBe("bottom");
    expect(zoneAt(0.5, 0.5)).toBe("center");
  });
});
