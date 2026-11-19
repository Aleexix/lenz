import { describe, expect, it } from "vitest";
import { insertIndex, programTitle, sessionTitle, tabLabel } from "./tab-identity";

describe("identidad de pestañas", () => {
  it("sin nombre muestra Terminal N", () => {
    expect(tabLabel("", 0)).toBe("Terminal 1");
    expect(tabLabel("  ", 2)).toBe("Terminal 3");
    expect(tabLabel("api", 0)).toBe("api");
  });

  it("calcula dónde insertar según la mitad de cada pestaña", () => {
    const tabs: [number, number][] = [
      [0, 100],
      [100, 200],
      [200, 300],
    ];
    expect(insertIndex(10, tabs)).toBe(0);
    expect(insertIndex(60, tabs)).toBe(1);
    expect(insertIndex(160, tabs)).toBe(2);
    expect(insertIndex(290, tabs)).toBe(3);
  });
});

describe("programTitle", () => {
  it("quita el ícono o el cargando de delante", () => {
    expect(programTitle("✳ revisar-pr")).toBe("revisar-pr");
    expect(programTitle("⠐ Arreglar el login")).toBe("Arreglar el login");
    expect(programTitle("Claude Code")).toBe("Claude Code");
  });

  it("descarta rutas y títulos vacíos", () => {
    expect(programTitle("C:\\Program Files\\PowerShell\\7\\pwsh.exe")).toBeNull();
    expect(programTitle("/bin/zsh")).toBeNull();
    expect(programTitle("pwsh.exe")).toBeNull();
    expect(programTitle("  ✳ ")).toBeNull();
    expect(programTitle(undefined)).toBeNull();
  });
});

describe("sessionTitle", () => {
  it("el nombre que puso el usuario manda", () => {
    expect(sessionTitle({ title: "Mío", renamed: true }, "✳ otro")).toBe("Mío");
  });

  it("sin renombrar, usa el del programa si sirve", () => {
    expect(sessionTitle({ title: "claude" }, "✳ revisar-pr")).toBe("revisar-pr");
    expect(sessionTitle({ title: "pwsh" }, "C:\\x\\pwsh.exe")).toBe("pwsh");
    expect(sessionTitle({ title: "pwsh" }, undefined)).toBe("pwsh");
  });
});
