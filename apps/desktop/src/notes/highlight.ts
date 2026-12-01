import { syntaxTree } from "@codemirror/language";
import {
  type ChangeSpec,
  type EditorState,
  type Extension,
  type Range,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { t } from "@/i18n/i18n";

/**
 * Subrayado de colores en las notas. En el Markdown, el amarillo es `==texto==` (el de Obsidian)
 * y los demás `<mark style="background: #RRGGBBAA;">texto</mark>` (el formato del plugin
 * Highlightr): así la nota se ve igual al abrirla en Obsidian. Al elegir texto aparece una barra
 * con los colores; Mod+Shift+H subraya en amarillo (o lo quita).
 */

export const HIGHLIGHT_COLORS = {
  yellow: "#FFD60A",
  green: "#4ADE80",
  blue: "#60A5FA",
  pink: "#F472B6",
  red: "#F87171",
  purple: "#A78BFA",
} as const;

export type HighlightColor = keyof typeof HIGHLIGHT_COLORS;

const COLOR_IDS = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[];

/** Opacidad del fondo (en hex): deja leer el texto en el tema oscuro y en el claro. */
const ALPHA = "59";

/** Un subrayado dentro de un texto: todo (`from..to`) y lo subrayado (`innerFrom..innerTo`). */
export type HighlightMatch = {
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
  /** Color de fondo tal como está en el Markdown (con su opacidad). */
  background: string;
  /** El de la paleta, si es uno de ellos. */
  color: HighlightColor | null;
};

const PATTERN =
  /==(?=[^=\s])([^=\n]*?[^=\s])==|<mark style="background:\s*(#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?);?">(.*?)<\/mark>/g;

const colorOf = (hex: string): HighlightColor | null =>
  COLOR_IDS.find((c) => HIGHLIGHT_COLORS[c].toLowerCase() === hex.slice(0, 7).toLowerCase()) ??
  null;

/** Los subrayados de una línea; `offset` es dónde empieza la línea en el documento. */
export function findHighlights(text: string, offset = 0): HighlightMatch[] {
  const out: HighlightMatch[] = [];
  for (const m of text.matchAll(PATTERN)) {
    const from = offset + (m.index ?? 0);
    const to = from + m[0].length;
    if (m[1] !== undefined) {
      out.push({
        from,
        to,
        innerFrom: from + 2,
        innerTo: to - 2,
        background: `${HIGHLIGHT_COLORS.yellow}${ALPHA}`,
        color: "yellow",
      });
    } else {
      const hex = m[2] ?? "";
      const inner = m[3] ?? "";
      const close = "</mark>".length;
      out.push({
        from,
        to,
        innerFrom: to - close - inner.length,
        innerTo: to - close,
        background: hex,
        color: colorOf(hex),
      });
    }
  }
  return out;
}

/** El Markdown de `text` subrayado en `color`. */
export function wrapHighlight(text: string, color: HighlightColor): string {
  if (color === "yellow") return `==${text}==`;
  return `<mark style="background: ${HIGHLIGHT_COLORS[color]}${ALPHA};">${text}</mark>`;
}

/**
 * Lo que queda de `line` entre `from` y `to` (relativos a la línea) al aplicarle `color`
 * (`null` = quitar). Los subrayados que se cruzan con el tramo se quitan y el tramo, ampliado a
 * ellos, queda con el color nuevo. Si ya estaba todo de ese color, se quita (alterna).
 * Devuelve `null` si no hay nada que cambiar.
 */
export function highlightEdit(
  line: string,
  from: number,
  to: number,
  color: HighlightColor | null,
): { from: number; to: number; insert: string } | null {
  const hits = findHighlights(line).filter((m) =>
    from === to ? m.from <= from && from <= m.to : m.from < to && m.to > from,
  );
  if (hits.length === 0) {
    if (!color || from === to) return null;
    const text = line.slice(from, to);
    const lead = text.length - text.trimStart().length;
    const core = text.trim();
    if (!core) return null;
    const start = from + lead;
    return { from: start, to: start + core.length, insert: wrapHighlight(core, color) };
  }
  const regionFrom = Math.min(from, hits[0]?.from ?? from);
  const regionTo = Math.max(to, hits[hits.length - 1]?.to ?? to);
  let plain = "";
  let at = regionFrom;
  for (const m of hits) {
    plain += line.slice(at, m.from) + line.slice(m.innerFrom, m.innerTo);
    at = m.to;
  }
  plain += line.slice(at, regionTo);
  const covered =
    hits.every((m) => m.color === color) &&
    hits.length === 1 &&
    (hits[0]?.from ?? 0) <= from &&
    to <= (hits[0]?.to ?? 0);
  if (!color || covered) return { from: regionFrom, to: regionTo, insert: plain };
  const lead = plain.length - plain.trimStart().length;
  const core = plain.trim();
  const tail = plain.slice(lead + core.length);
  return {
    from: regionFrom,
    to: regionTo,
    insert: plain.slice(0, lead) + (core ? wrapHighlight(core, color) : "") + tail,
  };
}

/** Subraya (o quita, con `null`) lo elegido en cada línea. */
export function applyHighlight(view: EditorView, color: HighlightColor | null): boolean {
  const { state } = view;
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n += 1) {
      if (seen.has(n)) continue;
      seen.add(n);
      const line = state.doc.line(n);
      const from = Math.max(range.from, line.from) - line.from;
      const to = Math.min(range.to, line.to) - line.from;
      const edit = highlightEdit(line.text, from, to, color);
      if (edit)
        changes.push({ from: line.from + edit.from, to: line.from + edit.to, insert: edit.insert });
    }
  }
  if (changes.length === 0) return false;
  view.dispatch(state.update({ changes, scrollIntoView: true, userEvent: "input" }));
  return true;
}

const CODE = new Set(["InlineCode", "FencedCode", "CodeBlock", "CodeText"]);

/** ¿`pos` está dentro de código? Ahí `==` es texto. */
function inCode(state: EditorState, pos: number): boolean {
  for (
    let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(
      pos,
      1,
    );
    node;
    node = node.parent
  ) {
    if (CODE.has(node.name)) return true;
  }
  return false;
}

const hiddenMark = Decoration.replace({});

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const active = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n += 1)
      active.add(n);
  }
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      for (const m of findHighlights(line.text, line.from)) {
        if (inCode(state, m.from)) continue;
        if (m.innerTo > m.innerFrom) {
          out.push(
            Decoration.mark({
              class: "cm-md-highlight",
              attributes: { style: `background-color: ${m.background}` },
            }).range(m.innerFrom, m.innerTo),
          );
        }
        // Los símbolos solo se ven en la línea del cursor, como el resto del formato.
        if (!active.has(line.number)) {
          out.push(hiddenMark.range(m.from, m.innerFrom));
          out.push(hiddenMark.range(m.innerTo, m.to));
        }
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(out, true);
}

const render = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      )
        this.decorations = build(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** La barra de colores, sobre el texto elegido. */
function toolbar(state: EditorState): readonly Tooltip[] {
  const range = state.selection.main;
  if (range.empty) return [];
  return [
    {
      pos: range.from,
      above: true,
      strictSide: false,
      arrow: false,
      create: (view) => {
        const m = t().notes.highlight;
        const dom = document.createElement("div");
        dom.className = "cm-lenz-hl";
        dom.setAttribute("role", "toolbar");
        dom.setAttribute("aria-label", m.toolbar);
        const button = (label: string, onClick: () => void) => {
          const b = document.createElement("button");
          b.type = "button";
          b.title = label;
          b.setAttribute("aria-label", label);
          // Sin robarle el foco al editor: la selección sigue ahí.
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", (e) => {
            e.preventDefault();
            onClick();
            view.focus();
          });
          dom.append(b);
          return b;
        };
        for (const color of COLOR_IDS) {
          const b = button(m.colors[color], () => applyHighlight(view, color));
          b.className = "cm-lenz-hl-swatch";
          b.style.setProperty("--hl", HIGHLIGHT_COLORS[color]);
        }
        const clear = button(m.remove, () => applyHighlight(view, null));
        clear.className = "cm-lenz-hl-clear";
        clear.innerHTML =
          '<svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="5.2"/><path d="M3.4 10.6l7.2-7.2"/></svg>';
        return { dom };
      },
    },
  ];
}

const toolbarField = StateField.define<readonly Tooltip[]>({
  create: toolbar,
  update: (value, tr) => (tr.docChanged || tr.selection ? toolbar(tr.state) : value),
  provide: (f) => showTooltip.computeN([f], (state) => state.field(f)),
});

const theme = EditorView.theme({
  ".cm-md-highlight": { borderRadius: "3px", padding: "1px 0" },
  ".cm-tooltip.cm-lenz-hl": {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "4px 6px",
    border: "1px solid var(--color-navy-800)",
    borderRadius: "8px",
    backgroundColor: "var(--color-navy-900)",
    boxShadow: "0 8px 24px rgb(0 0 0 / 0.35)",
  },
  ".cm-lenz-hl button": {
    display: "grid",
    placeItems: "center",
    width: "18px",
    height: "18px",
    padding: "0",
    border: "none",
    borderRadius: "999px",
    cursor: "pointer",
    background: "transparent",
    transition: "transform 120ms",
  },
  ".cm-lenz-hl button:active": { transform: "scale(0.92)" },
  ".cm-lenz-hl button:focus-visible": {
    outline: "2px solid var(--color-electric-400)",
    outlineOffset: "1px",
  },
  ".cm-lenz-hl-swatch": {
    backgroundColor: "var(--hl) !important",
    boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.2)",
  },
  ".cm-lenz-hl-swatch:hover": { transform: "scale(1.12)" },
  ".cm-lenz-hl-clear": { color: "var(--syn-muted)", marginLeft: "2px" },
  ".cm-lenz-hl-clear:hover": { color: "var(--color-ice)" },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-lenz-hl button": { transition: "none" },
  },
});

/** Ver y poner subrayados de colores en una nota. */
export function noteHighlights(): Extension {
  return [render, toolbarField, theme];
}
