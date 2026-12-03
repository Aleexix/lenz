import { describe, expect, it } from "vitest";
import {
  baseName,
  dirName,
  extension,
  isInside,
  joinPath,
  newEntryParts,
  rebasePath,
  relativePath,
} from "./paths";

describe("rutas", () => {
  it("une respetando el separador del sistema", () => {
    expect(joinPath("C:\\dev\\lenz", "src")).toBe("C:\\dev\\lenz\\src");
    expect(joinPath("C:\\", "dev")).toBe("C:\\dev");
    expect(joinPath("/Users/ana/app", "index.html")).toBe("/Users/ana/app/index.html");
  });

  it("nombre y extensión", () => {
    expect(baseName("C:\\dev\\lenz\\index.HTML")).toBe("index.HTML");
    expect(extension("C:\\dev\\lenz\\index.HTML")).toBe("html");
    expect(extension("/a/.gitignore")).toBe("");
    expect(extension("/a/Makefile")).toBe("");
  });

  it("relativa a la carpeta, con / para usar en @ruta", () => {
    expect(relativePath("C:\\dev\\lenz", "C:\\dev\\lenz\\src\\app.ts")).toBe("src/app.ts");
    expect(relativePath("c:\\Dev\\Lenz\\", "C:\\dev\\lenz\\README.md")).toBe("README.md");
    expect(relativePath("/Users/ana/app", "/Users/ana/app/index.html")).toBe("index.html");
    expect(relativePath("/Users/ana/app", "/Users/ana/otra/x.ts")).toBe("/Users/ana/otra/x.ts");
    expect(relativePath("/Users/ana/app", "/Users/ana/APP/x.ts")).toBe("/Users/ana/APP/x.ts");
  });
});

describe("dirName", () => {
  it("devuelve la carpeta que contiene la ruta", () => {
    expect(dirName("C:\\proj\\src\\a.ts")).toBe("C:\\proj\\src");
    expect(dirName("C:\\a.ts")).toBe("C:\\");
    expect(dirName("/Users/ana/a.ts")).toBe("/Users/ana");
    expect(dirName("/a.ts")).toBe("/");
  });
});

describe("newEntryParts", () => {
  it("separa las carpetas del camino, como VS Code", () => {
    expect(newEntryParts("  util.ts ")).toEqual(["util.ts"]);
    expect(newEntryParts("src/lib\\util.ts")).toEqual(["src", "lib", "util.ts"]);
    expect(newEntryParts(".env")).toEqual([".env"]);
  });

  it("rechaza nombres que el sistema no acepta", () => {
    expect(newEntryParts("   ")).toBeNull();
    expect(newEntryParts("../fuera.ts")).toBeNull();
    expect(newEntryParts("a:b.ts")).toBeNull();
    expect(newEntryParts("nota?.md")).toBeNull();
    expect(newEntryParts("termina.")).toBeNull();
  });
});

describe("isInside y rebasePath", () => {
  it("reconoce lo que está dentro de una carpeta, no las que empiezan igual", () => {
    expect(isInside("/p/src/a.ts", "/p/src")).toBe(true);
    expect(isInside("/p/src", "/p/src")).toBe(true);
    expect(isInside("/p/src2/a.ts", "/p/src")).toBe(false);
  });

  it("cambia la carpeta de una ruta al renombrarla", () => {
    expect(rebasePath("/p/src/a.ts", "/p/src", "/p/lib")).toBe("/p/lib/a.ts");
    expect(rebasePath("/p/src", "/p/src", "/p/lib")).toBe("/p/lib");
    expect(rebasePath("/p/otra/a.ts", "/p/src", "/p/lib")).toBe("/p/otra/a.ts");
  });
});
