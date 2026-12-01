import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { type CSSProperties, useCallback, useEffect, useRef, type WheelEvent } from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { GraphIcon, SidebarOpenIcon } from "@/components/ui/icons";
import { languageFor, lenzEditorExtensions } from "@/explorer/editor-setup";
import { FileIcon, FolderIcon } from "@/explorer/file-icons";
import { markdownLivePreview, toggleTask } from "@/explorer/markdown-live";
import { t as messages, useT } from "@/i18n/i18n";
import { middleClickClose } from "@/lib/middle-click-close";
import { hasMod } from "@/lib/platform";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { useExplorerStore } from "@/stores/explorer-store";
import { isDirty, type OpenNote, useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import { applyHighlight, noteHighlights } from "./highlight";
import { NoteGraph } from "./NoteGraph";
import { setEditorDrop } from "./note-drag";
import { nameOf, noteTitle, parentOf } from "./note-paths";
import { insertAtPoint, refreshWikiLinks, wikiLinks } from "./wiki-links";

/**
 * Pestañas de las notas abiertas y el editor de la activa: un solo modo, con el formato en vivo
 * (los `#`, `**` y `[[ ]]` se esconden solos y aparecen al poner el cursor encima). El grafo es
 * una pestaña más (con su botón o Mod+G): se abre encima de la nota sin desmontar el editor.
 */
export function NoteEditorView() {
  const t = useT().notes;
  const notes = useNotesStore((s) => s.notes);
  const activePath = useNotesStore((s) => s.active);
  const vault = useNotesStore((s) => s.vault);
  const resolveConflict = useNotesStore((s) => s.resolveConflict);
  const closeNote = useNotesStore((s) => s.closeNote);
  const graphOpen = useNotesStore((s) => s.graphOpen);
  const graphTab = useNotesStore((s) => s.graphTab);
  const fontSize = useSettingsStore((s) => s.settings.editorFontSize);
  const showTree = useSettingsStore((s) => s.settings.notesSidebar);
  const update = useSettingsStore((s) => s.update);
  const graphKeys = useShortcutLabel("notesGraph");
  const leaveGraph = useCallback(() => useNotesStore.getState().setGraphOpen(false), []);
  const active = notes.find((n) => n.path === activePath) ?? null;

  return (
    <section aria-label={t.editor} className="relative flex h-full min-w-0 flex-col bg-navy-950">
      <div className="flex h-[34px] flex-none items-stretch border-navy-800 border-b bg-navy-975">
        {!showTree && (
          <div className="flex flex-none items-center border-navy-800 border-r px-1">
            <IconButton label={t.showTree} onClick={() => update({ notesSidebar: true })}>
              <SidebarOpenIcon className="size-3.5" />
            </IconButton>
          </div>
        )}
        <div
          role="tablist"
          aria-label={t.openNotes}
          className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {notes.map((n, i) => (
            <NoteTab
              key={n.id}
              note={n}
              last={i === notes.length - 1}
              selected={n.path === activePath && !graphOpen}
              single={notes.length === 1 && !graphTab}
            />
          ))}
          {graphTab && <GraphTab selected={graphOpen} />}
        </div>
        <div className="flex flex-none items-center border-navy-800 border-l px-1">
          <IconButton
            label={`${t.graph.open} (${graphKeys})`}
            pressed={graphOpen}
            onClick={() => {
              const store = useNotesStore.getState();
              if (graphOpen) store.closeGraph();
              else store.setGraphOpen(true);
            }}
          >
            <GraphIcon className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {!active || !vault ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-body text-ice/60">
          {t.pickNote}
        </div>
      ) : (
        <>
          <div className="flex h-8 flex-none items-center gap-1.5 border-navy-800 border-b pr-3 pl-3 text-small text-ice/60">
            <Breadcrumb path={active.path} />
            <SaveStatus note={active} />
          </div>

          {active.conflict && (
            <Banner tone="warn" text={t.conflict}>
              <Button variant="ghost" onClick={() => void resolveConflict(active.path, true)}>
                {t.useDisk}
              </Button>
              <Button onClick={() => void resolveConflict(active.path, false)}>{t.keepMine}</Button>
            </Banner>
          )}
          {active.missing && !active.conflict && active.text !== null && (
            <Banner tone="warn" text={t.missing}>
              <Button variant="ghost" onClick={() => void closeNote(active.path)}>
                {t.closeNote}
              </Button>
              <Button onClick={() => void resolveConflict(active.path, false)}>
                {t.saveAgain}
              </Button>
            </Banner>
          )}
          {active.saveError && !active.conflict && (
            <p
              role="alert"
              className="m-0 flex-none border-err/30 border-b bg-err/10 px-3 py-1.5 text-err text-xs"
            >
              {t.saveFailed(active.saveError)}
            </p>
          )}

          <div className="relative min-h-0 flex-1">
            {active.text === null ? (
              active.reason || active.missing ? (
                <div className="flex h-full items-center justify-center p-6 text-center text-body text-ice/60">
                  {t.cantOpen(active.reason)}
                </div>
              ) : null
            ) : (
              <div className="absolute inset-0">
                <NoteCode note={active} fontSize={fontSize} />
              </div>
            )}
          </div>
        </>
      )}

      {/* El grafo tapa la nota sin desmontar el editor: no se pierde el deshacer ni el cursor. */}
      {graphOpen && (
        <div className="absolute inset-x-0 top-[34px] bottom-0 z-10">
          <NoteGraph onLeave={leaveGraph} />
        </div>
      )}
    </section>
  );
}

function Banner({
  tone,
  text,
  children,
}: {
  tone: "warn";
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      data-tone={tone}
      className="flex flex-none flex-wrap items-center gap-2 border-amber-400/30 border-b bg-amber-400/10 px-3 py-1.5 text-amber-100 text-xs"
    >
      <span className="flex-1">{text}</span>
      {children}
    </div>
  );
}

/** Guardando… / Guardado / Sin guardar, discreto al lado de la ruta. */
function SaveStatus({ note }: { note: OpenNote }) {
  const t = useT().notes;
  if (note.text === null) return null;
  const label = note.saving ? t.saving : isDirty(note) ? t.unsaved : t.saved;
  return (
    <span aria-live="polite" className="flex-none text-caption text-ice/50 tabular-nums">
      {label}
    </span>
  );
}

/** Carpetas › nota, con sus íconos (como en el explorador). */
function Breadcrumb({ path }: { path: string }) {
  const folders = parentOf(path).split("/").filter(Boolean);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden" title={path}>
      {folders.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: la ruta no cambia de orden.
        <span key={i} className="flex flex-none items-center gap-1">
          <FolderIcon name={part} open={false} />
          <span className="whitespace-nowrap">{part}</span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3.5 2l3 3-3 3" />
          </svg>
        </span>
      ))}
      <span className="flex min-w-0 items-center gap-1.5 text-ice">
        <FileIcon name={nameOf(path)} />
        <span className="truncate">{noteTitle(path)}</span>
      </span>
    </span>
  );
}

/** La pestaña del grafo: como la de una nota, con su ícono. */
function GraphTab({ selected }: { selected: boolean }) {
  const t = useT().notes;
  const close = () => useNotesStore.getState().closeGraph();
  const middleClose = middleClickClose(close);
  return (
    <div
      className={`group relative flex w-[160px] min-w-[110px] max-w-[160px] flex-[0_1_160px] items-center border-navy-800 border-l text-body ${
        selected ? "bg-navy-900/70 text-ice" : "text-ice/60 hover:bg-ice/[0.03] hover:text-ice"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={() => useNotesStore.getState().setGraphOpen(true)}
        {...middleClose}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pr-1 pl-3 text-left text-inherit focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
      >
        <GraphIcon className="size-3.5 flex-none" />
        <span className="truncate">{t.graph.tab}</span>
      </button>
      <button
        type="button"
        aria-label={t.close(t.graph.tab)}
        title={t.close(t.graph.tab)}
        onClick={close}
        {...middleClose}
        className={`mr-2 flex size-[18px] flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 ${
          selected ? "" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <svg
          width="9"
          height="9"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2 2l6 6M8 2L2 8" />
        </svg>
      </button>
      {selected && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-electric-400"
        />
      )}
    </div>
  );
}

function NoteTab({
  note,
  last,
  selected,
  single,
}: {
  note: OpenNote;
  last: boolean;
  selected: boolean;
  single: boolean;
}) {
  const t = useT().notes;
  const dirty = isDirty(note);
  const title = noteTitle(note.path);
  const close = () => void useNotesStore.getState().closeNote(note.path);
  const middleClose = middleClickClose(close);
  return (
    <div
      className={`group relative flex w-[200px] min-w-[120px] max-w-[200px] flex-[0_1_200px] items-center text-body ${
        last ? "" : "border-navy-800 border-r"
      } ${selected ? "bg-navy-900/70 text-ice" : "text-ice/60 hover:bg-ice/[0.03] hover:text-ice"}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        title={note.path}
        onClick={() => useNotesStore.getState().setActive(note.path)}
        {...middleClose}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pr-1 pl-3 text-left text-inherit focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
      >
        <FileIcon name={nameOf(note.path)} />
        <span className="truncate">{title}</span>
      </button>
      <button
        type="button"
        aria-label={t.close(title)}
        title={t.close(title)}
        onClick={close}
        {...middleClose}
        className={`mr-2 flex size-[18px] flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 ${
          selected || dirty ? "" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        {dirty ? <span className="size-2 rounded-full bg-warn group-hover:hidden" /> : null}
        <svg
          width="9"
          height="9"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
          className={dirty ? "hidden group-hover:block" : ""}
        >
          <path d="M2 2l6 6M8 2L2 8" />
        </svg>
      </button>
      {selected && !single && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-electric-400"
        />
      )}
    </div>
  );
}

/** El cambio mínimo que lleva de `a` a `b`: lo que difiere entre el principio y el final iguales. */
function minimalChange(a: string, b: string) {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}

/** El texto de la nota centrado, a lo ancho de un documento. */
const noteLayout = EditorView.theme({
  ".cm-content": { margin: "0 auto" },
});

/** El lenguaje Markdown (lo necesita el formato en vivo): se carga una vez para todas las notas. */
const language = new Compartment();
let markdownExt: Extension | null = null;
let markdownLoad: Promise<Extension | null> | null = null;
const loadMarkdown = () => {
  markdownLoad ??= languageFor("nota.md").then((ext) => {
    markdownExt = ext;
    return ext;
  });
  return markdownLoad;
};

/**
 * El editor CodeMirror. Una sola vista; cada nota guarda su `EditorState` (deshacer, cursor y
 * desplazamiento) por su id, así cambiar de pestaña o renombrar no los pierde.
 */
function NoteCode({ note, fontSize }: { note: OpenNote; fontSize: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const idRef = useRef(note.id);
  const editText = useNotesStore((s) => s.editText);
  const zoom = useExplorerStore((s) => s.zoom);
  const loaded = note.text !== null;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({ parent: host });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Se olvidan los estados de las pestañas cerradas.
  const openIds = useNotesStore((s) => s.notes.map((n) => n.id).join(" "));
  useEffect(() => {
    const alive = new Set(openIds.split(" "));
    for (const id of states.current.keys()) if (!alive.has(id)) states.current.delete(id);
  }, [openIds]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al cambiar de nota; lo que se escribe ya está en la vista.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || note.text === null) return;
    const previous = idRef.current;
    if (previous !== note.id && states.current.has(previous)) {
      states.current.set(previous, view.state);
    }
    idRef.current = note.id;
    const pathOf = () => useNotesStore.getState().notes.find((n) => n.id === idRef.current)?.path;
    const known = states.current.get(note.id);
    const state =
      known ??
      EditorState.create({
        doc: note.text,
        extensions: [
          basicSetup,
          language.of(markdownExt ?? []),
          lenzEditorExtensions(
            {
              onSave: () => {
                const path = pathOf();
                if (path) void useNotesStore.getState().save(path);
              },
              onZoom: zoom,
              // Las notas siempre se ajustan a lo ancho, como un documento.
              onToggleWrap: () => {},
            },
            true,
          ),
          markdownLivePreview({ headingMarksNearCursor: true }),
          // Subrayado de colores: barra al elegir texto.
          noteHighlights(),
          // Mod+L (configurable): pone un check o lo marca. Mod+Shift+H: subraya en amarillo.
          EditorView.domEventHandlers({
            keydown: (e, view) => {
              if (isShortcut(e, "notesHighlight")) {
                e.preventDefault();
                return applyHighlight(view, "yellow");
              }
              if (!isShortcut(e, "notesTask")) return false;
              e.preventDefault();
              return toggleTask(view);
            },
          }),
          wikiLinks({
            resolver: () => useNotesStore.getState().resolver,
            source: () => pathOf() ?? "",
            open: (target) => void useNotesStore.getState().openLink(target, pathOf() ?? ""),
            createLabel: (name) => messages().notes.createNamed(name),
          }),
          noteLayout,
          EditorView.updateListener.of((update) => {
            const path = pathOf();
            if (update.docChanged && path) editText(path, update.state.doc.toString());
          }),
        ],
      });
    states.current.set(note.id, state);
    view.setState(state);
    // Si se está poniendo nombre a la nota recién creada, el foco queda en ese campo.
    if (!useNotesStore.getState().renaming) view.focus();
    if (known || markdownExt) return;
    let cancelled = false;
    void loadMarkdown().then((ext) => {
      if (cancelled || !ext || idRef.current !== note.id) return;
      viewRef.current?.dispatch({ effects: language.reconfigure(ext) });
    });
    return () => {
      cancelled = true;
    };
  }, [note.id, loaded]);

  // Si el texto cambió desde afuera (se recargó del disco, o se arreglaron sus enlaces), se
  // cambia solo el tramo distinto: así el cursor y el deshacer siguen donde estaban.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || note.text === null || idRef.current !== note.id) return;
    const current = view.state.doc.toString();
    if (current !== note.text) view.dispatch({ changes: minimalChange(current, note.text) });
  }, [note.text, note.id]);

  // Cambiaron las notas de la bóveda: los enlaces que no existían pueden existir ahora.
  const resolver = useNotesStore((s) => s.resolver);
  useEffect(() => {
    if (resolver) viewRef.current?.dispatch({ effects: refreshWikiLinks.of(null) });
  }, [resolver]);

  // Soltar una nota del árbol sobre el editor escribe un enlace a ella.
  useEffect(() => {
    setEditorDrop((x, y, link) => {
      const view = viewRef.current;
      return view ? insertAtPoint(view, x, y, `[[${link}]]`) : false;
    });
    return () => setEditorDrop(null);
  }, []);

  // Mod+rueda del mouse: zoom, como en el editor de archivos.
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!hasMod(e)) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1 : -1);
  };

  return (
    <div
      className="absolute inset-0"
      style={{ "--lenz-editor-font": `${fontSize + 1}px` } as CSSProperties}
      onWheel={onWheel}
    >
      <div ref={hostRef} className="h-full w-full" />
    </div>
  );
}
