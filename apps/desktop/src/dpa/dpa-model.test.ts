import { describe, expect, it } from "vitest";
import type { DpaTicket } from "@/lib/ipc";
import { ageDays, dpaColumns, filterColumns, ticketMatches } from "./dpa-model";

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

describe("ticketMatches", () => {
  const t = ticket("T-42", "Abierto", { summary: "Revisión del cargue de ventas", client: "Acme" });

  it("busca por el resumen sin importar mayúsculas ni tildes", () => {
    expect(ticketMatches(t, "REVISION")).toBe(true);
    expect(ticketMatches(t, "cargue")).toBe(true);
    expect(ticketMatches(t, "compras")).toBe(false);
  });

  it("pide todas las palabras, en cualquier orden, y mira cliente y código", () => {
    expect(ticketMatches(t, "ventas revisión")).toBe(true);
    expect(ticketMatches(t, "ventas compras")).toBe(false);
    expect(ticketMatches(t, "acme")).toBe(true);
    expect(ticketMatches(t, "t-42")).toBe(true);
  });

  it("sin texto deja pasar todo", () => {
    expect(ticketMatches(t, "   ")).toBe(true);
  });
});

describe("filterColumns", () => {
  it("deja las columnas aunque queden vacías", () => {
    const columns = dpaColumns([
      ticket("A", "Abierto", { summary: "Cargue de ventas" }),
      ticket("B", "Investigando", { summary: "Error en reporte" }),
    ]);
    const out = filterColumns(columns, "ventas");
    expect(out.map((c) => c.tickets.length)).toEqual([1, 0]);
  });
});
