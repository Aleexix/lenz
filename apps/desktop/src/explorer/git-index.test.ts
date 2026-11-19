import { describe, expect, it } from "vitest";
import { buildGitIndex, dirChange, fileChange } from "./git-index";

const index = buildGitIndex({
  root: "C:/PROJECTS/Lenz",
  files: [
    { path: "apps/desktop/src/App.tsx", change: "modified" },
    { path: "apps/desktop/src/nuevo.ts", change: "untracked" },
    { path: "docs/borradores/", change: "untracked" },
    { path: "CLAUDE.md", change: "modified" },
  ],
});

describe("estado de git en el explorador", () => {
  it("encuentra los archivos aunque la ruta venga con \\ y otras mayúsculas (Windows)", () => {
    expect(fileChange(index, "C:\\PROJECTS\\Lenz\\apps\\desktop\\src\\App.tsx")).toBe("modified");
    expect(fileChange(index, "c:\\projects\\lenz\\CLAUDE.md")).toBe("modified");
    expect(fileChange(index, "C:\\PROJECTS\\Lenz\\package.json")).toBeNull();
  });

  it("las carpetas toman el cambio más importante de adentro", () => {
    expect(dirChange(index, "C:\\PROJECTS\\Lenz\\apps")).toBe("modified");
    expect(dirChange(index, "C:\\PROJECTS\\Lenz\\apps\\desktop\\src")).toBe("modified");
    expect(dirChange(index, "C:\\PROJECTS\\Lenz\\docs")).toBe("untracked");
    expect(dirChange(index, "C:\\PROJECTS\\Lenz\\crates")).toBeNull();
  });

  it("lo que está dentro de una carpeta nueva entera queda sin seguir", () => {
    expect(fileChange(index, "C:\\PROJECTS\\Lenz\\docs\\borradores\\idea.md")).toBe("untracked");
    expect(dirChange(index, "C:\\PROJECTS\\Lenz\\docs\\borradores\\viejo")).toBe("untracked");
  });

  it("funciona con rutas de macOS", () => {
    const mac = buildGitIndex({
      root: "/Users/ana/lenz",
      files: [{ path: "src/a.ts", change: "added" }],
    });
    expect(fileChange(mac, "/Users/ana/lenz/src/a.ts")).toBe("added");
    expect(dirChange(mac, "/Users/ana/lenz/src")).toBe("added");
  });
});
