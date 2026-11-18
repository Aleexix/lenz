import type { ISearchOptions, SearchAddon } from "@xterm/addon-search";
import { type KeyboardEvent, useEffect, useState } from "react";
import { useT } from "@/i18n/i18n";

type TerminalSearchProps = {
  addon: SearchAddon;
  onClose: () => void;
};

/**
 * Resaltado de coincidencias (requiere `allowProposedApi` en la terminal). xterm pide colores
 * literales: son los de la marca (`styles.css`): navy-800, electric-400/600 e ice.
 */
const SEARCH_OPTIONS: ISearchOptions = {
  decorations: {
    matchBackground: "#1a2f6e",
    matchOverviewRuler: "#5b9bff",
    activeMatchBackground: "#2f6bf0",
    activeMatchColorOverviewRuler: "#eef3fd",
  },
};

type Results = { index: number; count: number };

/** Caja de búsqueda que flota sobre la terminal. Enter / Shift+Enter navegan, Esc cierra. */
export function TerminalSearch({ addon, onClose }: TerminalSearchProps) {
  const t = useT().terminal;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);

  useEffect(() => {
    const sub = addon.onDidChangeResults(({ resultIndex, resultCount }) =>
      setResults({ index: resultIndex, count: resultCount }),
    );
    return () => {
      sub.dispose();
      addon.clearDecorations();
    };
  }, [addon]);

  const find = (term: string, direction: "next" | "previous", incremental = false) => {
    if (!term) {
      addon.clearDecorations();
      setResults(null);
      return;
    }
    if (direction === "next") addon.findNext(term, { ...SEARCH_OPTIONS, incremental });
    else addon.findPrevious(term, SEARCH_OPTIONS);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "Enter") {
      e.preventDefault();
      find(query, e.shiftKey ? "previous" : "next");
    }
  };

  let status = "";
  if (query && results) {
    status =
      results.count === 0 ? t.find.noResults : t.find.count(results.index + 1, results.count);
  }

  return (
    <search className="absolute top-2 right-4 z-10 flex items-center gap-1 rounded-lg border border-electric-400/30 bg-navy-900/95 p-1 pl-2.5 font-mono text-xs shadow-lg shadow-black/40 backdrop-blur-sm">
      <input
        // biome-ignore lint/a11y/noAutofocus: se abre a pedido del usuario para escribir enseguida.
        autoFocus
        type="text"
        aria-label={t.search}
        placeholder={t.find.placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          find(e.target.value, "next", true);
        }}
        onKeyDown={onKeyDown}
        className="w-48 bg-transparent text-ice outline-none placeholder:text-ice/35"
      />
      <span aria-live="polite" className="min-w-20 text-right text-ice/45">
        {status}
      </span>
      <SearchButton label={t.find.previous} onClick={() => find(query, "previous")}>
        ↑
      </SearchButton>
      <SearchButton label={t.find.next} onClick={() => find(query, "next")}>
        ↓
      </SearchButton>
      <SearchButton label={t.find.close} onClick={onClose}>
        ×
      </SearchButton>
    </search>
  );
}

type SearchButtonProps = { label: string; onClick: () => void; children: string };

function SearchButton({ label, onClick, children }: SearchButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-6 items-center justify-center rounded-md text-ice/60 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
    >
      {children}
    </button>
  );
}
