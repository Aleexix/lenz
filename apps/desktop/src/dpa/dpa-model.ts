import type { DpaError, DpaTicket } from "@/lib/ipc";

/** Una columna del Tablero de DPA: un estado de BCM con sus tickets. */
export type DpaColumn = {
  /** Clave estable (`status:` y el estado en minúsculas). */
  id: string;
  /** El nombre tal como viene de BCM. */
  name: string;
  tickets: DpaTicket[];
};

/**
 * Orden de los estados que ya conocemos de la tabla de Tickets: el flujo de trabajo de izquierda
 * a derecha. Los que no estén aquí van después, por nombre. (Los cerrados y cancelados no llegan:
 * el daemon no los pide.)
 */
const FLOW = ["abierto", "investigando", "trabajo en proceso", "pendiente por cliente"];

const normalize = (text: string) => text.trim().toLocaleLowerCase("es");

/** Id de la columna de un estado (también da su color). */
export const columnIdOf = (status: string) => `status:${normalize(status)}`;

/** Peso de un estado para ordenar las columnas: el flujo primero y después el resto. */
const rank = (status: string): number => {
  const flow = FLOW.indexOf(status);
  return flow >= 0 ? flow : FLOW.length;
};

/**
 * Columnas automáticas: una por cada estado que traen los tickets, con su mismo nombre. Dentro de
 * cada columna, los más nuevos arriba.
 */
export function dpaColumns(tickets: readonly DpaTicket[]): DpaColumn[] {
  const byStatus = new Map<string, DpaColumn>();
  for (const ticket of tickets) {
    const key = normalize(ticket.status);
    let column = byStatus.get(key);
    if (!column) {
      column = { id: columnIdOf(ticket.status), name: ticket.status.trim(), tickets: [] };
      byStatus.set(key, column);
    }
    column.tickets.push(ticket);
  }
  const columns = [...byStatus.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "es"))
    .map(([, column]) => column);
  for (const column of columns) column.tickets.sort(newestFirst);
  return columns;
}

const createdMs = (ticket: DpaTicket) => {
  const ms = ticket.created ? Date.parse(ticket.created) : Number.NaN;
  return Number.isNaN(ms) ? 0 : ms;
};

const newestFirst = (a: DpaTicket, b: DpaTicket) =>
  createdMs(b) - createdMs(a) || b.code.localeCompare(a.code);

/** Texto para comparar sin mayúsculas ni tildes: «Revisión» y «revision» son lo mismo. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

/**
 * ¿El ticket coincide con lo que se busca? Por su resumen (el nombre que se ve en la tarjeta) y
 * también por cliente o código. Cada palabra tiene que aparecer, en cualquier orden.
 */
export function ticketMatches(ticket: DpaTicket, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold([ticket.summary, ticket.client ?? "", ticket.code].join(" "));
  return words.every((w) => haystack.includes(w));
}

/** Las columnas con solo los tickets que coinciden: las columnas no desaparecen al buscar. */
export function filterColumns(columns: readonly DpaColumn[], query: string): DpaColumn[] {
  if (!query.trim()) return [...columns];
  return columns.map((c) => ({ ...c, tickets: c.tickets.filter((t) => ticketMatches(t, query)) }));
}

/** Días desde que se creó el ticket (`null` si BCM no manda la fecha o no se entiende). */
export function ageDays(ticket: DpaTicket, now: number): number | null {
  const ms = createdMs(ticket);
  if (!ms) return null;
  return Math.max(0, Math.floor((now - ms) / 86_400_000));
}

type ErrorTexts = { auth: string; network: string; api: (detail: string) => string };

/** El error de BCM, en palabras para el analista. */
export function errorText(error: DpaError, texts: ErrorTexts): string {
  if (error.kind === "auth") return texts.auth;
  if (error.kind === "network") return texts.network;
  return texts.api(error.detail);
}
