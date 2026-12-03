import { syntaxTree } from "@codemirror/language";
import {
  type ChangeSpec,
  type EditorState,
  type Extension,
  Prec,
  type Range,
} from "@codemirror/state";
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

/**
 * Casilla de una lista de tareas (`- [ ]` / `- [x]`). Un clic la marca o desmarca cambiando el
 * texto; el cursor no se mueve.
 */
class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-md-check";
    box.checked = this.checked;
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => {
      e.preventDefault();
      const at = view.posAtDOM(box);
      if (isTaskBox(view.state.sliceDoc(at, at + 3))) {
        view.dispatch({ changes: { from: at + 1, to: at + 2, insert: this.checked ? " " : "x" } });
      }
    });
    return box;
  }
  ignoreEvent() {
    return true;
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

/** ¿Algún cursor está entre `from` y `to` (incluidos)? */
const cursorIn = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((r) => r.head >= from && r.head <= to);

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
          case "ListMark": {
            // En una tarea, la viñeta se esconde: queda solo la casilla (salvo con el cursor encima).
            const task = node.node.nextSibling;
            if (task?.name === "Task") {
              const marker = task.firstChild;
              const end = marker?.name === "TaskMarker" ? marker.to : task.from;
              if (!cursorIn(state, node.from, end)) hide(node.from, node.to, true);
              return;
            }
            // Solo las viñetas (`-`, `*`, `+`); las listas numeradas dejan su número.
            if (inactive && /^[-*+]$/.test(state.doc.sliceString(node.from, node.to))) {
              out.push(bullet.range(node.from, node.to));
            }
            return;
          }
          case "Task": {
            const marker = node.node.firstChild;
            if (marker?.name !== "TaskMarker") return;
            const checked = /x/i.test(state.doc.sliceString(marker.from, marker.to));
            const start = lineAt(node.from).from;
            if (!cursorIn(state, start, marker.to)) {
              out.push(
                Decoration.replace({ widget: new CheckboxWidget(checked) }).range(
                  marker.from,
                  marker.to,
                ),
              );
            }
            if (checked && node.to > marker.to + 1) {
              out.push(markClass("cm-md-done").range(marker.to + 1, node.to));
            }
            return;
          }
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
  // El título principal queda separado del resto por una línea (y el H2, por una más suave).
  ".cm-md-h1": {
    fontSize: "1.9em",
    lineHeight: "1.3",
    paddingTop: "0.5em !important",
    // Padding y no margen: CodeMirror mide la altura de cada línea con su padding.
    paddingBottom: "0.35em !important",
    borderBottom: `1px solid ${C.line}`,
  },
  ".cm-md-h2": {
    fontSize: "1.5em",
    lineHeight: "1.35",
    paddingTop: "0.45em !important",
    paddingBottom: "0.15em !important",
    borderBottom: `1px solid color-mix(in srgb, ${C.line} 55%, transparent)`,
  },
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
  ".cm-md-check": {
    appearance: "none",
    width: "1.05em",
    height: "1.05em",
    margin: "0 0.5em 0 0.05em",
    verticalAlign: "-0.18em",
    border: `1.5px solid ${C.muted}`,
    borderRadius: "5px",
    cursor: "pointer",
    transition: "background-color 120ms, border-color 120ms",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundSize: "78%",
  },
  ".cm-md-check:hover": { borderColor: C.blue },
  ".cm-md-check:checked": {
    backgroundColor: C.blue,
    borderColor: C.blue,
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5l3 3 6-7'/%3E%3C/svg%3E\")",
  },
  ".cm-md-check:focus-visible": { outline: `2px solid ${C.blue}`, outlineOffset: "2px" },
  ".cm-md-done, .cm-md-done *": { color: `${C.muted} !important`, textDecoration: "line-through" },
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

/**
 * Mod+L en las notas: en cada línea elegida, pone un check (`- [ ] `, o `[ ] ` después de una
 * viñeta que ya estaba) o, si ya lo tiene, lo marca o desmarca.
 */
export function toggleTask(view: EditorView): boolean {
  const changes = taskChanges(view.state);
  if (changes.length === 0) return false;
  view.dispatch(view.state.update({ changes, scrollIntoView: true, userEvent: "input" }));
  return true;
}

/** Los cambios de `toggleTask` para la selección de `state` (aparte, para probarlos sin vista). */
export function taskChanges(state: EditorState): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    for (
      let n = state.doc.lineAt(range.from).number;
      n <= state.doc.lineAt(range.to).number;
      n += 1
    ) {
      if (seen.has(n)) continue;
      seen.add(n);
      const line = state.doc.line(n);
      const task = /^(\s*[-*+] \[)([ xX])\]/.exec(line.text);
      if (task?.[1] && task[2]) {
        const at = line.from + task[1].length;
        changes.push({ from: at, to: at + 1, insert: task[2] === " " ? "x" : " " });
        continue;
      }
      const item = /^(\s*[-*+] )/.exec(line.text);
      if (item?.[1]) changes.push({ from: line.from + item[1].length, insert: "[ ] " });
      else {
        const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
        changes.push({ from: line.from + indent, insert: "- [ ] " });
      }
    }
  }
  return changes;
}

/** ¿El texto en `at` es una casilla (`[ ]`, `[x]`)? Con eso un clic la marca o desmarca. */
export const isTaskBox = (text: string) => /^\[[ xX]\]$/.test(text);

/** Extensiones para editar un Markdown con formato (como Obsidian). */
export function markdownLivePreview(options: LiveOptions = {}): Extension {
  return [livePreview(options), Prec.high(theme), EditorView.lineWrapping];
}
