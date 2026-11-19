import { describe, expect, it } from "vitest";
import { fileIconName, folderIconName } from "./file-icons";

describe("íconos del explorador", () => {
  it("usa el ícono del nombre exacto antes que el de la extensión", () => {
    expect(fileIconName(".gitignore")).toBe("git");
    expect(fileIconName("package.json")).toBe("nodejs");
    expect(fileIconName("pnpm-lock.yaml")).toBe("pnpm");
    expect(fileIconName("README.md")).toBe("readme");
  });

  it("prueba la extensión más larga primero", () => {
    expect(fileIconName("pane-layout.test.ts")).toBe("test-ts");
    expect(fileIconName("vite-env.d.ts")).toBe("typescript-def");
    expect(fileIconName("TerminalTabs.tsx")).toBe("react_ts");
    expect(fileIconName("session.rs")).toBe("rust");
    expect(fileIconName(".env")).toBe("tune");
  });

  it("sin coincidencia es un archivo genérico", () => {
    expect(fileIconName("sin-extension")).toBe("file");
  });

  it("carpetas conocidas, abiertas y cerradas", () => {
    expect(folderIconName("src", false)).toBe("folder-src");
    expect(folderIconName("src", true)).toBe("folder-src-open");
    expect(folderIconName("cualquier-cosa", true)).toBe("folder-open");
  });
});
