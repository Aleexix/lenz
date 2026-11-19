import { describe, expect, it } from "vitest";
import { parseSettings } from "@/settings/persistence";
import { initials, newProject, PROJECT_COLORS, parseProject, projectForPath } from "./projects";

describe("proyectos", () => {
  it("las iniciales salen de una o dos palabras", () => {
    expect(initials("Lenz")).toBe("L");
    expect(initials("belltech-api")).toBe("BA");
    expect(initials("landing web")).toBe("LW");
  });

  it("un proyecto nuevo toma un color que nadie use", () => {
    const a = newProject("C:\\PROJECTS\\Lenz", [], "a");
    const b = newProject("C:\\PROJECTS\\api", [a], "b");
    expect(a.name).toBe("Lenz");
    expect(a.color).toBe(PROJECT_COLORS[0]);
    expect(b.color).toBe(PROJECT_COLORS[1]);
    expect(a.icon).toEqual({ kind: "initials" });
  });

  it("una carpeta pertenece al proyecto más específico que la contiene", () => {
    const outer = newProject("C:\\PROJECTS", [], "outer");
    const lenz = newProject("C:\\PROJECTS\\Lenz", [outer], "lenz");
    const projects = [outer, lenz];
    expect(projectForPath(projects, "c:\\projects\\lenz\\apps")?.id).toBe("lenz");
    expect(projectForPath(projects, "C:\\PROJECTS\\Lenz")?.id).toBe("lenz");
    expect(projectForPath(projects, "C:\\PROJECTS\\LenzOtro")?.id).toBe("outer");
    expect(projectForPath(projects, "D:\\otra")).toBeNull();
  });

  it("descarta íconos y colores que no sirven", () => {
    expect(
      parseProject({ id: "x", path: "/a", color: "rojo", icon: { kind: "symbol", name: "nope" } }),
    ).toEqual({
      id: "x",
      path: "/a",
      name: "a",
      color: PROJECT_COLORS[0],
      icon: { kind: "initials" },
    });
    expect(parseProject({ id: "x" })).toBeNull();
  });

  it("los ajustes de antes (una sola carpeta) se convierten en el primer proyecto", () => {
    const settings = parseSettings(JSON.stringify({ v: 1, explorerRoot: "C:\\PROJECTS\\Lenz" }));
    expect(settings.projects).toHaveLength(1);
    expect(settings.projects[0]?.path).toBe("C:\\PROJECTS\\Lenz");
    expect(settings.activeProject).toBe(settings.projects[0]?.id);
  });
});
