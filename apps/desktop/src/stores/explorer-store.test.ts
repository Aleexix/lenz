import { beforeEach, describe, expect, it } from "vitest";
import { type OpenFile, useExplorerStore } from "./explorer-store";

const file = (path: string, text = "x"): OpenFile => ({
  path,
  name: path.split("/").pop() ?? path,
  text,
  savedText: "x",
  reason: null,
  modified: 1,
  conflict: false,
  saveError: null,
  svgAsCode: false,
});

const state = () => useExplorerStore.getState();

describe("archivos abiertos por proyecto", () => {
  beforeEach(() => {
    useExplorerStore.setState({ files: [], activePath: null, expanded: {}, byProject: {} });
  });

  it("cada proyecto vuelve con sus archivos, el activo y los cambios sin guardar", () => {
    useExplorerStore.setState({
      files: [file("/a/uno.ts", "editado"), file("/a/dos.ts")],
      activePath: "/a/dos.ts",
      expanded: { "/a": true, "/a/src": true },
    });
    state().openProject("p-a", "p-b", null);
    expect(state().files).toEqual([]);
    expect(state().activePath).toBeNull();

    useExplorerStore.setState({ files: [file("/b/tres.ts")], activePath: "/b/tres.ts" });
    state().openProject("p-b", "p-a", null);
    expect(state().files.map((f) => f.path)).toEqual(["/a/uno.ts", "/a/dos.ts"]);
    expect(state().files[0]?.text).toBe("editado");
    expect(state().activePath).toBe("/a/dos.ts");

    state().openProject("p-a", "p-b", null);
    expect(state().files.map((f) => f.path)).toEqual(["/b/tres.ts"]);
  });
});
