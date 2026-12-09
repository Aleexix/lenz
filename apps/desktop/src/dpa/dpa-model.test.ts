import { describe, expect, it } from "vitest";
import type { DpaTicket } from "@/lib/ipc";
import { ageDays, dpaColumns } from "./dpa-model";

const ticket = (code: string, status: string, extra: Partial<DpaTicket> = {}): DpaTicket => ({
  code,
  summary: code,
  detail: null,
  status,
  client: null,
  created: null,
  ...extra,
});

describe("dpaColumns", () => {
  it("arma una columna por estado, en el orden del flujo", () => {
    const columns = dpaColumns([
      ticket("A", "Pendiente Por Cliente"),
      ticket("B", "Trabajo En Proceso"),
      ticket("C", "Abierto"),
    ]);
    expect(columns.map((c) => c.name)).toEqual([
      "Abierto",
      "Trabajo En Proceso",
      "Pendiente Por Cliente",
    ]);
  });

  it("no inventa columnas: sin tickets no hay ninguna", () => {
    expect(dpaColumns([])).toEqual([]);
  });

  it("junta el mismo estado escrito distinto y deja los nuevos en medio por nombre", () => {
    const columns = dpaColumns([
      ticket("A", "abierto"),
      ticket("B", "Abierto "),
      ticket("C", "Zeta"),
      ticket("D", "Beta"),
      ticket("E", "Investigando"),
    ]);
    expect(columns.map((c) => c.name)).toEqual(["abierto", "Investigando", "Beta", "Zeta"]);
    expect(columns[0]?.tickets.map((t) => t.code).sort()).toEqual(["A", "B"]);
  });

  it("ordena cada columna con los más nuevos arriba", () => {
    const columns = dpaColumns([
      ticket("viejo", "Abierto", { created: "2026-01-01T00:00:00" }),
      ticket("nuevo", "Abierto", { created: "2026-12-01T00:00:00" }),
    ]);
    expect(columns[0]?.tickets.map((t) => t.code)).toEqual(["nuevo", "viejo"]);
  });
});

describe("ageDays", () => {
  it("cuenta días enteros y no inventa fechas", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(ageDays(ticket("A", "x", { created: "2026-12-07T10:00:00Z" }), now)).toBe(2);
    expect(ageDays(ticket("A", "x"), now)).toBeNull();
    expect(ageDays(ticket("A", "x", { created: "no es fecha" }), now)).toBeNull();
  });
});
