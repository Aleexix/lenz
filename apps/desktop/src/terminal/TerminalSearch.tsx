import type { ISearchOptions } from "@xterm/addon-search";
import { ArrowDown, ArrowUp, CaseSensitive, Regex, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { useT } from "@/i18n/i18n";
import { SEARCH_DECORATIONS, searchAddon } from "./terminal-search";

type TerminalSearchProps = {
  sessionId: string;
  /** Cambia para volver a darle el foco al campo (al pulsar el atajo con la barra ya abierta). */
  focusSignal: number;
  onClose: () => void;
};

/**
 * Barra de búsqueda de una terminal (arriba a la derecha del panel): resalta todos los resultados
 * en el historial y salta entre ellos. Enter, el siguiente; Shift+Enter, el anterior; Esc cierra.
 */
export function TerminalSearch({ sessionId, focusSignal, onClose }: TerminalSearchProps) {
  const t = useT().terminal.find;
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [results, setResults] = useState({ index: -1, count: 0 });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusSignal` solo pide el foco.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  useEffect(() => {
    const addon = searchAddon(sessionId);
    if (!addon) return;
    const sub = addon.onDidChangeResults(({ resultIndex, resultCount }) =>
      setResults({ index: resultIndex, count: resultCount }),
    );
    return () => {
      sub.dispose();
      addon.clearDecorations();
    };
  }, [sessionId]);

  const options = (incremental: boolean): ISearchOptions => ({
    caseSensitive,
    regex,
    incremental,
    decorations: SEARCH_DECORATIONS,
  });

  const find = (direction: "next" | "previous", incremental = false) => {
    const addon = searchAddon(sessionId);
    if (!addon) return;
    if (!query) {
      addon.clearDecorations();
      setResults({ index: -1, count: 0 });
      return;
    }
    try {
      if (direction === "next") addon.findNext(query, options(incremental));
      else addon.findPrevious(query, options(incremental));
    } catch {
      // Una expresión regular a medio escribir: sin resultados hasta que sea válida.
      addon.clearDecorations();
      setResults({ index: -1, count: 0 });
    }
  };
  const findRef = useRef(find);
  findRef.current = find;

  // Busca mientras se escribe (y al cambiar las opciones), sin saltar si el actual sigue sirviendo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `find` lee estos mismos valores.
  useEffect(() => {
    findRef.current("next", true);
  }, [query, caseSensitive, regex]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      find(e.shiftKey ? "previous" : "next");
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <search
      aria-label={t.label}
      className="lenz-pop absolute top-2 right-3 z-20 flex origin-top-right items-center gap-1 rounded-lg border border-navy-800 bg-navy-900 py-1 focus-within:border-electric-400 pr-1 pl-2.5 shadow-pop"
    >
      <input
        ref={inputRef}
        type="text"
        aria-label={t.label}
        placeholder={t.placeholder}
        value={query}
        spellCheck={false}
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={onKeyDown}
        className="h-6 w-44 min-w-0 border-0 bg-transparent text-body text-ice outline-none placeholder:text-ice/60"
      />
      <span
        aria-live="polite"
        className={`min-w-16 px-1 text-right font-mono text-caption tabular-nums ${query && results.count === 0 ? "text-err" : "text-ice/60"}`}
      >
        {query ? t.results(results.index, results.count) : ""}
      </span>
      <IconButton
        label={t.caseSensitive}
        pressed={caseSensitive}
        onClick={() => setCaseSensitive((v) => !v)}
      >
        <CaseSensitive aria-hidden="true" className="size-[15px]" />
      </IconButton>
      <IconButton label={t.regex} pressed={regex} onClick={() => setRegex((v) => !v)}>
        <Regex aria-hidden="true" className="size-[14px]" />
      </IconButton>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-navy-800" />
      <IconButton
        label={t.previous}
        disabled={results.count === 0}
        onClick={() => find("previous")}
      >
        <ArrowUp aria-hidden="true" className="size-[14px]" />
      </IconButton>
      <IconButton label={t.next} disabled={results.count === 0} onClick={() => find("next")}>
        <ArrowDown aria-hidden="true" className="size-[14px]" />
      </IconButton>
      <IconButton label={t.close} onClick={onClose}>
        <X aria-hidden="true" className="size-[14px]" />
      </IconButton>
    </search>
  );
}
