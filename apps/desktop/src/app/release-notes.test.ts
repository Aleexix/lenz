import { describe, expect, it } from "vitest";
import { notesFor, parseChangelog, parseNotes, RELEASES } from "./release-notes";

const MD = `# Novedades

Texto de introducción.

- Esta viñeta es de la introducción, no de una versión.

## 0.2.0

### Nuevo

- Una cosa nueva.
- Otra.

### Arreglos

* Un arreglo.

## 0.1.9 — 1 dic 2026

- Suelta, sin grupo.

## Próxima

- No es una versión.
`;

describe("parseChangelog", () => {
  it("separa las versiones con sus grupos", () => {
    expect(parseChangelog(MD)).toEqual([
      {
        version: "0.2.0",
        groups: [
          { title: "Nuevo", items: ["Una cosa nueva.", "Otra."] },
          { title: "Arreglos", items: ["Un arreglo."] },
        ],
      },
      { version: "0.1.9", groups: [{ title: null, items: ["Suelta, sin grupo."] }] },
    ]);
  });
});

describe("parseNotes", () => {
  it("lee el cuerpo del release e ignora lo que no son viñetas", () => {
    const body = "### Mejoras\n\n- Más rápido.\n\nDescarga Lenz desde https://example.com";
    expect(parseNotes(body)).toEqual([{ title: "Mejoras", items: ["Más rápido."] }]);
  });
});

describe("CHANGELOG del repo", () => {
  it("se lee y la versión actual de la app tiene novedades", async () => {
    const { version } = (await import("../../package.json")).default;
    expect(RELEASES.length).toBeGreaterThan(0);
    expect(notesFor(version)).not.toBeNull();
  });
});
