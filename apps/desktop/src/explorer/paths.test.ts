import { describe, expect, it } from "vitest";
import { baseName, extension, joinPath, relativePath } from "./paths";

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
