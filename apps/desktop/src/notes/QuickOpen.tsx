import { useEffect, useMemo, useRef, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { FileIcon } from "@/explorer/file-icons";
import { useT } from "@/i18n/i18n";
import { isMac } from "@/lib/platform";
import { useNotesStore } from "@/stores/notes-store";
import { nameOf, noteTitle, parentOf } from "./note-paths";
import { rankNotes } from "./quick-open-rank";

/** Cuántos resultados se muestran como mucho. */
const MAX_RESULTS = 40;

/**
 * Buscador rápido de notas (Mod+O, como en Obsidian): se escribe parte del nombre y Enter la
 * abre. Sin texto muestra las últimas modificadas. Shift+Enter crea una nota con lo escrito.
 */
export function QuickOpen() {
  const t = useT().notes;
  const open = useNotesStore((s) => s.quickOpen);
  const entries = useNotesStore((s) => s.entries);
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setSelected(0);
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const results = useMemo(
    () => rankNotes(entries ?? [], query).slice(0, MAX_RESULTS),
    [entries, query],
  );

  // El elegido siempre a la vista al moverse con las flechas.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const close = () => useNotesStore.getState().setQuickOpen(false);
  const choose = (path: string) => {
    close();
    void useNotesStore.getState().openNote(path);
  };
  const create = () => {
    const name = query.trim();
    if (!name) return;
    close();
    void useNotesStore.getState().openOrCreate(name);
  };

  const createKeys = isMac ? "⇧↵" : "Shift ↵";

  return (
    <dialog
      ref={ref}
      aria-label={t.quickOpen}
      onClose={close}
      onKeyDown={(e) => {
        // Esc cierra el buscador, no lo que haya detrás.
        if (e.key === "Escape") e.stopPropagation();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="m-auto mt-[12vh] w-[min(560px,92vw)] overflow-hidden rounded-xl border border-navy-800 bg-navy-950 p-0 text-ice shadow-overlay backdrop:bg-navy-975/60 open:starting:-translate-y-1 open:starting:opacity-0 transition-[opacity,translate] duration-150 motion-reduce:transition-none"
    >
      {open && (
        <>
          <div className="flex items-center gap-2 border-navy-800 border-b px-3">
            <SearchIcon className="size-4 flex-none text-ice/50" />
            <input
              autoFocus
              aria-label={t.quickOpen}
              placeholder={t.quickOpenHint}
              value={query}
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelected(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const step = e.key === "ArrowDown" ? 1 : -1;
                  setSelected((i) =>
                    results.length ? (i + step + results.length) % results.length : 0,
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const hit = results[selected];
                  if (e.shiftKey || !hit) create();
                  else choose(hit.path);
                }
              }}
              className="h-12 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ice outline-none placeholder:text-ice/40"
            />
          </div>
          <ul
            ref={listRef}
            className="m-0 max-h-[50vh] list-none overflow-y-auto p-1.5 [scrollbar-width:thin]"
          >
            {!query.trim() && results.length > 0 && (
              <li className="px-2.5 pt-1 pb-1.5 font-medium text-[10.5px] text-ice/45 uppercase tracking-[0.08em]">
                {t.recent}
              </li>
            )}
            {results.map((r, i) => (
              <li key={r.path}>
                <button
                  type="button"
                  data-index={i}
                  onClick={() => choose(r.path)}
                  onPointerMove={() => setSelected(i)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-body ${
                    i === selected ? "bg-electric-600/25 text-ice" : "bg-transparent text-ice/85"
                  }`}
                >
                  <FileIcon name={nameOf(r.path)} />
                  <Highlighted text={noteTitle(r.path)} marks={r.marks} />
                  {parentOf(r.path) && (
                    <span className="ml-auto min-w-0 truncate pl-3 text-caption text-ice/40">
                      {parentOf(r.path)}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {query.trim() && (
              <li>
                <button
                  type="button"
                  onClick={create}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-body ${
                    results.length === 0
                      ? "bg-electric-600/25 text-ice"
                      : "bg-transparent text-ice/60 hover:text-ice"
                  }`}
                >
                  <span className="grid size-4 place-items-center text-electric-400">+</span>
                  {t.createNamed(query.trim())}
                  <kbd className="ml-auto font-mono text-caption text-ice/40">{createKeys}</kbd>
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </dialog>
  );
}

/** El título con las letras que coinciden resaltadas. */
function Highlighted({ text, marks }: { text: string; marks: number[] }) {
  if (!marks.length) return <span className="truncate">{text}</span>;
  const set = new Set(marks);
  return (
    <span className="truncate">
      {[...text].map((ch, i) =>
        set.has(i) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: las letras del título no cambian de orden.
          <mark key={i} className="bg-transparent font-semibold text-electric-400">
            {ch}
          </mark>
        ) : (
          ch
        ),
      )}
    </span>
  );
}
