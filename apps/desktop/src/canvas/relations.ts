import type { Messages } from "@/i18n/i18n";
import type { ContentKind } from "./types";

/** Nombre de la relación según el tipo de nodo de origen y de destino (textos en `i18n/`). */
export const relationLabel = (t: Messages, from: ContentKind, to: ContentKind): string =>
  t.canvas.relations[`${from}>${to}`] ?? "";
