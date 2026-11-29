import { describe, expect, it } from "vitest";
import { setFrontmatterProperty } from "./frontmatter";

describe("frontmatter", () => {
  it("crea el bloque si la nota no tiene", () => {
    expect(setFrontmatterProperty("# Hola\n", "zona", "Ideas")).toBe(
      "---\nzona: Ideas\n---\n# Hola\n",
    );
  });

  it("agrega, reemplaza y quita sin tocar lo demás", () => {
    const text = "---\ncategoria: ideas\n---\n# Hola";
    const added = setFrontmatterProperty(text, "zona", "Laboratorio");
    expect(added).toBe("---\ncategoria: ideas\nzona: Laboratorio\n---\n# Hola");
    const replaced = setFrontmatterProperty(added, "zona", "Proyectos");
    expect(replaced).toBe("---\ncategoria: ideas\nzona: Proyectos\n---\n# Hola");
    expect(setFrontmatterProperty(replaced, "zona", null)).toBe(text);
  });

  it("borra el bloque si queda vacío y respeta los saltos de Windows", () => {
    expect(setFrontmatterProperty("---\r\nzona: Ideas\r\n---\r\n# Hola", "zona", null)).toBe(
      "# Hola",
    );
    expect(setFrontmatterProperty("# Hola\r\n", "zona", "Ideas")).toBe(
      "---\r\nzona: Ideas\r\n---\r\n# Hola\r\n",
    );
  });

  it("reemplaza los alias y las listas, y pone comillas si hace falta", () => {
    const text = "---\nZone:\n  - Viejo\ntitle: x\n---\n";
    expect(setFrontmatterProperty(text, "zona", "Ideas: 2026", ["zone"])).toBe(
      '---\nzona: "Ideas: 2026"\ntitle: x\n---\n',
    );
  });

  it("quitar algo que no está no cambia nada", () => {
    expect(setFrontmatterProperty("# Hola", "zona", null)).toBe("# Hola");
    expect(setFrontmatterProperty("---\ntitle: x\n---\n", "zona", null)).toBe(
      "---\ntitle: x\n---\n",
    );
  });
});
