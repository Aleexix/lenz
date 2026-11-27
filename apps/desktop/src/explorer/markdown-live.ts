import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, Prec, type Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

/**
 * Markdown con formato mientras se edita, como el "Live Preview" de Obsidian: `# Título` se ve
 * como un título, `**negrita**` en negrita, las listas con viñetas… Los símbolos (`#`, `**`,
 * `[]()`) solo aparecen en las líneas donde está el cursor, para poder editarlos.
 *
 * Usa el árbol de sintaxis de @codemirror/lang-markdown: no hace nada hasta que el lenguaje se
 * cargó (`languageFor` en editor-setup.ts).
 */

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-md-bullet";
    el.textContent = "•";
    return el;
  }
}

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const lineClass = (className: string) => Decoration.line({ class: className });
const markClass = (className: string) => Decoration.mark({ class: className });

/** Líneas (números) que tocan la selección: ahí se ven los símbolos. */
function activeLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n += 1) lines.add(n);
  }
  return lines;
}

type LiveOptions = {
  /**
   * Los `#` de un título se ocultan también en la línea del cursor, salvo que el cursor esté
   * sobre ellos (al principio de la línea): así el título se ve como título mientras se escribe.
   */
  headingMarksNearCursor?: boolean;
};

/** ¿Algún cursor está entre el principio de la línea y justo después de los `#`? */
function cursorOnMarks(state: EditorState, from: number, to: number): boolean {
  const lineStart = state.doc.lineAt(from).from;
  return state.selection.ranges.some((r) => r.head >= lineStart && r.head <= to + 1);
}

function build(view: EditorView, options: LiveOptions = {}): DecorationSet {
  const { state } = view;
  const active = activeLines(state);
  const out: Range<Decoration>[] = [];
  const lineAt = (pos: number) => state.doc.lineAt(pos);
  const isActive = (from: number, to: number) => {
    for (let n = lineAt(from).number; n <= lineAt(to).number; n += 1)
      if (active.has(n)) return true;
    return false;
  };
  /** Oculta `from..to` y, si lo sigue un espacio, también el espacio. */
  const hide = (from: number, to: number, withSpace = false) => {
    const end = withSpace && state.doc.sliceString(to, to + 1) === " " ? to + 1 : to;
    if (end > from) out.push(hidden.range(from, end));
  };
  /** Clase en cada línea de un bloque. */
  const eachLine = (from: number, to: number, className: string) => {
    for (let n = lineAt(from).number; n <= lineAt(to).number; n += 1) {
      out.push(lineClass(className).range(state.doc.line(n).from));
    }
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) {
          out.push(lineClass(`cm-md-h cm-md-h${heading[1]}`).range(lineAt(node.from).from));
          return;
        }
        const parent = node.node.parent?.name;
        const inactive = !isActive(node.from, node.to);
        switch (name) {
          case "HeaderMark":
            if (
              inactive ||
              (options.headingMarksNearCursor && !cursorOnMarks(state, node.from, node.to))
            )
              hide(node.from, node.to, true);
            return;
          case "StrongEmphasis":
            out.push(markClass("cm-md-strong").range(node.from, node.to));
            return;
          case "Emphasis":
            out.push(markClass("cm-md-em").range(node.from, node.to));
            return;
          case "Strikethrough":
            out.push(markClass("cm-md-strike").range(node.from, node.to));
            return;
          case "InlineCode":
            out.push(markClass("cm-md-code").range(node.from, node.to));
            return;
          case "EmphasisMark":
          case "StrikethroughMark":
            if (inactive) hide(node.from, node.to);
            return;
          case "CodeMark":
            if (parent === "InlineCode" && inactive) hide(node.from, node.to);
            return;
          case "Link":
            out.push(markClass("cm-md-link").range(node.from, node.to));
            return;
          case "LinkMark":
          case "URL":
            if (parent === "Link" && inactive) hide(node.from, node.to);
            return;
          case "Blockquote":
            eachLine(node.from, node.to, "cm-md-quote");
            return;
          case "QuoteMark":
            if (inactive) hide(node.from, node.to, true);
            return;
          case "ListMark":
            // Solo las viñetas (`-`, `*`, `+`); las listas numeradas dejan su número.
            if (inactive && /^[-*+]$/.test(state.doc.sliceString(node.from, node.to))) {
              out.push(bullet.range(node.from, node.to));
            }
            return;
          case "HorizontalRule":
            out.push(lineClass("cm-md-hr").range(lineAt(node.from).from));
            if (inactive) hide(node.from, node.to);
            return;
          case "FencedCode":
          case "CodeBlock":
            eachLine(node.from, node.to, "cm-md-fence");
            out.push(lineClass("cm-md-fence-first").range(lineAt(node.from).from));
            out.push(lineClass("cm-md-fence-last").range(lineAt(node.to).from));
            // Sin el cursor adentro, las líneas ``` quedan como el borde del bloque.
            if (name === "FencedCode" && inactive) {
              const first = lineAt(node.from);
              const last = lineAt(node.to);
              hide(first.from, first.to);
              if (last.number !== first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text)) {
                hide(last.from, last.to);
              }
            }
            // El código de adentro se ve tal cual.
            return false;
          default:
            return;
        }
      },
    });
  }
  return Decoration.set(out, true);
}

const livePreview = (options: LiveOptions) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, options);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = build(update.view, options);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

/** Colores del tema (`styles.css`): siguen al tema, al acento y al modo claro. */
const C = {
  ice: "var(--color-ice)",
  muted: "var(--syn-muted)",
  blue: "var(--color-electric-400)",
  line: "var(--color-navy-800)",
  panel: "color-mix(in srgb, var(--color-navy-900) 75%, transparent)",
};

const theme = EditorView.theme({
  // Texto como en un documento (Obsidian), no como en un editor de código.
  ".cm-scroller": {
    fontFamily: '"Geist Variable", ui-sans-serif, system-ui, sans-serif',
    lineHeight: "1.75",
  },
  ".cm-content": { maxWidth: "820px", padding: "20px 0 40px" },
  // Sin números de línea: se lee como un documento.
  ".cm-gutters": { display: "none" },
  ".cm-line": { padding: "0 32px 0 20px" },
  ".cm-md-h": { color: C.ice, fontWeight: "700", letterSpacing: "-0.02em" },
  ".cm-md-h *": { color: `${C.ice} !important`, textDecoration: "none !important" },
  ".cm-md-h1": { fontSize: "1.9em", lineHeight: "1.3", paddingTop: "0.5em !important" },
  ".cm-md-h2": { fontSize: "1.5em", lineHeight: "1.35", paddingTop: "0.45em !important" },
  ".cm-md-h3": { fontSize: "1.25em", paddingTop: "0.35em !important" },
  ".cm-md-h4, .cm-md-h5, .cm-md-h6": { fontSize: "1.08em" },
  ".cm-md-strong, .cm-md-strong *": { fontWeight: "700", color: C.ice },
  ".cm-md-em, .cm-md-em *": { fontStyle: "italic" },
  ".cm-md-strike": { textDecoration: "line-through", color: C.muted },
  ".cm-md-code": {
    fontFamily: '"Geist Mono Variable", ui-monospace, monospace',
    fontSize: "0.88em",
    backgroundColor: "color-mix(in srgb, var(--color-electric-400) 13%, transparent)",
    borderRadius: "4px",
    padding: "1px 4px",
  },
  ".cm-md-link, .cm-md-link *": { color: `${C.blue} !important`, textDecoration: "none" },
  ".cm-md-quote": {
    borderLeft: `3px solid ${C.blue}`,
    paddingLeft: "16px !important",
    color: C.muted,
  },
  ".cm-md-bullet": { color: C.blue, fontWeight: "700", padding: "0 2px" },
  ".cm-md-hr": { borderBottom: `1px solid ${C.line}`, lineHeight: "0.9" },
  ".cm-md-fence": {
    fontFamily: '"Geist Mono Variable", ui-monospace, monospace',
    fontSize: "0.9em",
    lineHeight: "1.6",
    backgroundColor: C.panel,
    paddingLeft: "34px !important",
  },
  ".cm-md-fence-first": { borderRadius: "8px 8px 0 0", paddingTop: "6px !important" },
  ".cm-md-fence-last": { borderRadius: "0 0 8px 8px", paddingBottom: "6px !important" },
});

/** Extensiones para editar un Markdown con formato (como Obsidian). */
export function markdownLivePreview(options: LiveOptions = {}): Extension {
  return [livePreview(options), Prec.high(theme), EditorView.lineWrapping];
}
