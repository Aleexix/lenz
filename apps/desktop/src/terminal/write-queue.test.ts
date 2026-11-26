import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WriteQueue } from "./write-queue";

/** Terminal falsa: guarda lo escrito y avisa "procesado" cuando se le pide. */
function fakeTerm() {
  const writes: (Uint8Array | string)[] = [];
  const pending: (() => void)[] = [];
  return {
    writes,
    write(data: Uint8Array | string, cb?: () => void) {
      writes.push(data);
      if (cb) pending.push(cb);
    },
    /** xterm terminó de procesar la escritura más vieja. */
    done() {
      pending.shift()?.();
    },
    get inFlight() {
      return pending.length;
    },
  };
}

const bytes = (...values: number[]) => new Uint8Array(values);
const joined = (writes: (Uint8Array | string)[]) =>
  writes.flatMap((w) => (typeof w === "string" ? [...w].map((c) => c.charCodeAt(0)) : [...w]));

describe("control de flujo hacia xterm", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("con la terminal libre escribe en el acto; mientras procesa, junta en un bloque", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term);
    q.push(bytes(1));
    expect(term.writes).toEqual([bytes(1)]);
    q.push(bytes(2));
    q.push(bytes(3, 4));
    expect(term.writes).toHaveLength(1);
    term.done();
    expect(term.writes[1]).toEqual(bytes(2, 3, 4));
    expect(term.inFlight).toBe(1);
  });

  it("no pasa del presupuesto por escritura y no pierde ni reordena bytes", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term, { budget: 4 });
    q.push(bytes(0));
    const input = Array.from({ length: 23 }, (_, i) => i + 1);
    for (let i = 0; i < input.length; i += 5) q.push(new Uint8Array(input.slice(i, i + 5)));
    while (term.inFlight > 0) term.done();
    expect(term.writes.slice(1).every((w) => w.length <= 4)).toBe(true);
    expect(joined(term.writes)).toEqual([0, ...input]);
    expect(q.backlog).toBe(0);
  });

  it("los textos salen en su turno, entre los bytes", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term);
    q.push(bytes(1));
    q.push(bytes(2));
    q.push("fin");
    q.push(bytes(3));
    while (term.inFlight > 0) term.done();
    expect(term.writes).toEqual([bytes(1), bytes(2), "fin", bytes(3)]);
  });

  it("oculta escribe poco y cada tanto; al verse se pone al día enseguida", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term, { budget: 100, hiddenBudget: 2, hiddenIntervalMs: 250 });
    q.setVisible(false);
    q.push(bytes(1));
    q.push(bytes(2, 3, 4, 5));
    term.done();
    // Lo que sigue espera al intervalo.
    expect(term.writes).toHaveLength(1);
    vi.advanceTimersByTime(250);
    expect(term.writes[1]).toEqual(bytes(2, 3));
    q.setVisible(true);
    term.done();
    expect(term.writes[2]).toEqual(bytes(4, 5));
  });

  it("una oculta muy atrasada se pone al día a velocidad normal", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term, { budget: 8, hiddenBudget: 1, maxBacklog: 4 });
    q.setVisible(false);
    q.push(bytes(0));
    q.push(new Uint8Array(10));
    term.done();
    expect(term.writes[1]).toHaveLength(8);
  });

  it("`clear` descarta lo pendiente (la pantalla nueva lo reemplaza)", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term);
    q.push(bytes(1));
    q.push(bytes(2));
    q.clear();
    term.done();
    q.push(bytes(9));
    expect(term.writes).toEqual([bytes(1), bytes(9)]);
  });

  it("run corre la acción en su turno: después de lo anterior y antes de lo que sigue", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term);
    const log: string[] = [];
    q.push("\x1bc");
    q.run(() => log.push(`acción con ${term.writes.length} escrituras`));
    q.push(bytes(1));
    q.run(() => log.push("fin"));
    q.push(bytes(2));
    // xterm todavía procesa el reinicio: nada corre ni se escribe.
    expect(log).toEqual([]);
    expect(term.writes).toEqual(["\x1bc"]);
    term.done();
    expect(log).toEqual(["acción con 1 escrituras"]);
    // El bloque no cruza la acción: el 2 espera a que corra "fin".
    expect(term.writes).toEqual(["\x1bc", bytes(1)]);
    term.done();
    expect(log).toEqual(["acción con 1 escrituras", "fin"]);
    expect(term.writes).toEqual(["\x1bc", bytes(1), bytes(2)]);
    expect(q.backlog).toBe(0);
  });

  it("con la terminal libre, run corre en el acto; clear descarta las acciones pendientes", () => {
    const term = fakeTerm();
    const q = new WriteQueue(term);
    const ran = vi.fn();
    q.run(ran);
    expect(ran).toHaveBeenCalledTimes(1);
    q.push(bytes(1));
    const dropped = vi.fn();
    q.run(dropped);
    q.clear();
    term.done();
    expect(dropped).not.toHaveBeenCalled();
  });
});
