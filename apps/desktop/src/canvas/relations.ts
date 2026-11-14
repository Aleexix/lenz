import type { ContentKind } from "./types";

/** Nombre de la relación según el tipo de nodo de origen y de destino. */
const RELATIONS: Partial<Record<`${ContentKind}>${ContentKind}`, string>> = {
  "note>terminal": "contexto",
  "note>task": "contexto",
  "note>note": "relacionada",
  "task>terminal": "asignada a",
  "task>task": "bloquea",
  "task>note": "documenta",
  "terminal>terminal": "salida",
  "terminal>task": "cierra",
  "terminal>note": "registra en",
};

export const relationLabel = (from: ContentKind, to: ContentKind): string =>
  RELATIONS[`${from}>${to}`] ?? "";

export const KIND_LABEL: Record<ContentKind, string> = {
  terminal: "Terminal",
  task: "Tarea",
  note: "Nota",
};
