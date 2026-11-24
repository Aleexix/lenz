import { describe, expect, it } from "vitest";
import { parseSettings } from "@/settings/persistence";
import {
  ampollaBits,
  DOT_COUNT,
  dotIndex,
  newProject,
  PROJECT_COLORS,
  parseProject,
  projectForPath,
} from "./projects";

describe("proyectos", () => {
  it("Ampollas da el mismo patrón para el mismo proyecto y otro para otra variante", () => {
    const a = ampollaBits("lenz", 0);
    expect(a).toHaveLength(DOT_COUNT);
    expect(ampollaBits("lenz", 0)).toEqual(a);
    expect(ampollaBits("lenz", 1)).not.toEqual(a);
    expect(ampollaBits("api", 0)).not.toEqual(a);
    // El punto central siempre va encendido.
    expect(a[dotIndex(2, 2)]).toBe(true);
  });

  it("el patrón es simétrico: las columnas de la derecha copian a las de la izquierda", () => {
    for (let row = 0; row < 5; row++) {
      expect(dotIndex(row, 4)).toBe(dotIndex(row, 0));
      expect(dotIndex(row, 3)).toBe(dotIndex(row, 1));
    }
  });

  it("un proyecto nuevo toma un color que nadie use", () => {
    const a = newProject("C:\\PROJECTS\\Lenz", [], "a");
    const b = newProject("C:\\PROJECTS\\api", [a], "b");
    expect(a.name).toBe("Lenz");
    expect(a.color).toBe(PROJECT_COLORS[0]);
    expect(b.color).toBe(PROJECT_COLORS[1]);
    expect(a.icon).toEqual({ kind: "ampollas", seed: 0 });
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
      icon: { kind: "ampollas", seed: 0 },
    });
    expect(parseProject({ id: "x" })).toBeNull();
  });

  it("los íconos de iniciales de antes pasan a Ampollas y los puntos dibujados se conservan", () => {
    const old = parseProject({ id: "x", path: "/a", icon: { kind: "initials" } });
    expect(old?.icon).toEqual({ kind: "ampollas", seed: 0 });
    const bits = Array.from({ length: DOT_COUNT }, (_, i) => i % 2 === 0);
    expect(parseProject({ id: "x", path: "/a", icon: { kind: "dots", bits } })?.icon).toEqual({
      kind: "dots",
      bits,
    });
    expect(
      parseProject({ id: "x", path: "/a", icon: { kind: "dots", bits: [true] } })?.icon,
    ).toEqual({ kind: "ampollas", seed: 0 });
  });

  it("los ajustes de antes (una sola carpeta) se convierten en el primer proyecto", () => {
    const settings = parseSettings(JSON.stringify({ v: 1, explorerRoot: "C:\\PROJECTS\\Lenz" }));
    expect(settings.projects).toHaveLength(1);
    expect(settings.projects[0]?.path).toBe("C:\\PROJECTS\\Lenz");
    expect(settings.activeProject).toBe(settings.projects[0]?.id);
  });
});
