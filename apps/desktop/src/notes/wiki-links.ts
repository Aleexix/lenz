import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { type EditorState, type Extension, type Range, StateEffect } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { hasMod } from "@/lib/platform";
import { findLinks, isAttachment, type LinkResolver } from "./note-links";
import { noteTitle, parentOf } from "./note-paths";

/**
 * `[[Enlaces]]` en el editor de notas, como el Live Preview de Obsidian:
 * - Fuera de la línea del cursor se ven como un enlace (sin los corchetes; con el alias si tiene).
 *   Los que no llevan a ninguna nota se ven apagados, y al abrirlos se crea la nota.
 * - Clic abre la nota (en la línea del cursor, Mod+clic, para poder editarlo).
 * - Al escribir `[[` aparece la lista de notas; elegir una escribe el enlace más corto.
 */

type WikiLinkOptions = {
  /** Las notas de la bóveda (se lee cada vez: el árbol cambia mientras se escribe). */
  resolver: () => LinkResolver;
  /** Ruta de la nota que se está editando (cambia si se renombra). */
  source: () => string;
  /** Abrir un `[[destino]]` (o crear la nota, si no existe). */
  open: (target: string) => void;
  /** Texto de la opción para crear una nota que todavía no existe. */
  createLabel: (name: string) => string;
};

/** Se manda al editor cuando cambian las notas de la bóveda: vuelve a pintar los enlaces. */
export const refreshWikiLinks = StateEffect.define<null>();

const hidden = Decoration.replace({});

function activeLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n += 1) lines.add(n);
  }
  return lines;
}

function decorate(view: EditorView, options: WikiLinkOptions): DecorationSet {
  const { state } = view;
  const active = activeLines(state);
  const resolver = options.resolver();
  const source = options.source();
  const out: Range<Decoration>[] = [];
  for (const link of findLinks(state.doc.toString())) {
    if (link.embed && isAttachment(link.target)) continue;
    const missing = !link.markdown && resolver.resolve(link, source) === null;
    const mark = Decoration.mark({
      class: missing ? "cm-wikilink cm-wikilink-missing" : "cm-wikilink",
      attributes: {
        "data-target": link.markdown ? "" : link.target,
        "data-md-target": link.markdown ? link.target : "",
      },
    });
    // Los de Markdown ya los dibuja el formato en vivo: aquí solo se vuelven clicables.
    if (link.markdown) {
      out.push(mark.range(link.from, link.to));
      continue;
    }
    const line = state.doc.lineAt(link.from).number;
    if (active.has(line) || state.doc.lineAt(link.to).number !== line) {
      out.push(mark.range(link.from, link.to));
      continue;
    }
    // Sin el cursor: `[[destino#sección|alias]]` se ve como «alias» (o «destino › sección»).
    const open = link.from + (link.embed ? 3 : 2);
    const close = link.to - 2;
    const inner = state.doc.sliceString(open, close);
    const bar = inner.indexOf("|");
    out.push(hidden.range(link.from, open));
    if (bar >= 0) {
      out.push(hidden.range(open, open + bar + 1));
      out.push(mark.range(open + bar + 1, close));
    } else {
      out.push(mark.range(open, close));
    }
    out.push(hidden.range(close, link.to));
  }
  return Decoration.set(out, true);
}

function completions(options: WikiLinkOptions) {
  return (context: CompletionContext): CompletionResult | null => {
    const before = context.matchBefore(/\[\[[^[\]|#\n]*$/);
    if (!before) return null;
    const from = before.from + 2;
    const query = before.text.slice(2);
    const resolver = options.resolver();
    const source = options.source();
    // Si ya hay `]]` justo después (se escribió adentro de un enlace), no se repiten.
    const after = context.state.sliceDoc(context.pos, context.pos + 2);
    const closing = after === "]]" ? "" : "]]";
    const notes: Completion[] = resolver.notes
      .filter((path) => path !== source)
      .map((path) => {
        const text = resolver.shortest(path);
        const folder = parentOf(path);
        return {
          label: noteTitle(path),
          detail: folder || undefined,
          type: "text",
          // Las de la misma carpeta aparecen antes.
          boost: folder === parentOf(source) ? 1 : 0,
          apply: (view: EditorView, _c: Completion, start: number, end: number) => {
            view.dispatch({
              changes: { from: start, to: end, insert: `${text}${closing}` },
              selection: { anchor: start + text.length + (closing || after).length },
            });
          },
        };
      });
    const typed = query.trim();
    const exists = typed && resolver.resolve({ target: typed, markdown: false }, source);
    if (typed && !exists) {
      notes.push({
        label: typed,
        displayLabel: options.createLabel(typed),
        type: "keyword",
        boost: -99,
        apply: `${typed}${closing}`,
      });
    }
    return { from, options: notes, validFor: /^[^[\]|#\n]*$/ };
  };
}

/** Extensiones de `[[enlaces]]` para el editor de notas. */
export function wikiLinks(options: WikiLinkOptions): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorate(view, options);
      }
      update(update: ViewUpdate) {
        const refreshed = update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(refreshWikiLinks)),
        );
        if (update.docChanged || update.selectionSet || refreshed) {
          this.decorations = decorate(update.view, options);
        }
      }
    },
    { decorations: (p) => p.decorations },
  );

  const clicks = EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0) return false;
      const el = (event.target as HTMLElement).closest<HTMLElement>(".cm-wikilink");
      if (!el) return false;
      const pos = view.posAtDOM(el);
      const onActiveLine = activeLines(view.state).has(view.state.doc.lineAt(pos).number);
      // En la línea del cursor el enlace se está editando: abrirlo pide Mod+clic.
      if (onActiveLine && !hasMod(event)) return false;
      const wiki = el.dataset.target;
      const md = el.dataset.mdTarget;
      if (wiki) options.open(wiki);
      else if (md) {
        const resolver = options.resolver();
        const target = resolver.resolve({ target: md, markdown: true }, options.source());
        if (target) options.open(target.replace(/\.md$/i, ""));
      } else return false;
      event.preventDefault();
      return true;
    },
  });

  const theme = EditorView.baseTheme({
    ".cm-wikilink": {
      color: "var(--color-electric-400)",
      cursor: "pointer",
      textDecoration: "underline",
      textDecorationColor: "color-mix(in srgb, var(--color-electric-400) 35%, transparent)",
      textUnderlineOffset: "3px",
    },
    ".cm-wikilink:hover": { textDecorationColor: "var(--color-electric-400)" },
    ".cm-wikilink-missing": {
      color: "color-mix(in srgb, var(--color-electric-400) 55%, transparent)",
      textDecorationStyle: "dashed",
    },
  });

  return [plugin, clicks, theme, autocompletion({ override: [completions(options)] })];
}

/** Escribe `text` donde cae el puntero (p. ej. una nota soltada desde el árbol). */
export function insertAtPoint(view: EditorView, x: number, y: number, text: string): boolean {
  const pos = view.posAtCoords({ x, y });
  if (pos === null) return false;
  view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length } });
  view.focus();
  return true;
}
