/**
 * Búsqueda dentro de las terminales de la vista Terminal (`@xterm/addon-search`). Cada terminal
 * montada registra aquí su addon; la barra de búsqueda (`TerminalSearch.tsx`) lo pide por sesión.
 */
import { type ISearchOptions, SearchAddon } from "@xterm/addon-search";
import type { Terminal } from "@xterm/xterm";

const addons = new Map<string, SearchAddon>();

/** Carga el addon en la terminal de `sessionId`. Devuelve cómo quitarlo. */
export function attachSearch(sessionId: string, term: Terminal): () => void {
  const addon = new SearchAddon();
  term.loadAddon(addon);
  addons.set(sessionId, addon);
  return () => {
    if (addons.get(sessionId) === addon) addons.delete(sessionId);
    addon.dispose();
  };
}

export const searchAddon = (sessionId: string) => addons.get(sessionId) ?? null;

/**
 * Colores de los resultados (el addon pide `#RRGGBB`): todos en azul apagado y el actual en
 * amarillo, como en el editor. La regla de la derecha marca dónde están en el historial.
 */
export const SEARCH_DECORATIONS: NonNullable<ISearchOptions["decorations"]> = {
  matchBackground: "#27406b",
  matchBorder: "#27406b",
  matchOverviewRuler: "#5b8def",
  activeMatchBackground: "#e2b13c",
  activeMatchBorder: "#e2b13c",
  activeMatchColorOverviewRuler: "#e2b13c",
};
