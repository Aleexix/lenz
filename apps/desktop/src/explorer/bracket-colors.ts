import { syntaxTree } from "@codemirror/language";
import { type Range, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/** Colores por nivel de anidación (se repiten): ayudan a ver dónde abre y cierra cada bloque. */
const LEVELS = 4;
const marks = Array.from({ length: LEVELS }, (_, i) =>
  Decoration.mark({ class: `lenz-bracket-${i}` }),
);

const OPEN = "([{";
const CLOSE = ")]}";
/** En documentos enormes no se colorea (recorrer hasta la pantalla saldría caro). */
const MAX_SCAN = 400_000;

/** ¿Está la posición dentro de un string o comentario? (ahí los paréntesis no cuentan). */
function inTextOrComment(view: EditorView, pos: number): boolean {
  const name = syntaxTree(view.state).resolveInner(pos, 1).type.name;
  return /String|Comment|Template|Regexp|Text$/i.test(name);
}

function build(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const visibleEnd = view.visibleRanges[view.visibleRanges.length - 1]?.to ?? 0;
  if (visibleEnd > MAX_SCAN) return Decoration.none;
  const visibleStart = view.visibleRanges[0]?.from ?? 0;
  const found: Range<Decoration>[] = [];
  let depth = 0;
  const text = doc.sliceString(0, visibleEnd);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    const opening = OPEN.includes(ch);
    if (!opening && !CLOSE.includes(ch)) continue;
    // Solo se consulta el árbol de sintaxis en lo visible; antes, se cuenta igual (rápido).
    if (i >= visibleStart && inTextOrComment(view, i)) continue;
    if (opening) {
      if (i >= visibleStart)
        found.push(marks[depth % LEVELS]?.range(i, i + 1) as Range<Decoration>);
      depth++;
    } else {
      depth = Math.max(0, depth - 1);
      if (i >= visibleStart)
        found.push(marks[depth % LEVELS]?.range(i, i + 1) as Range<Decoration>);
    }
  }
  const builder = new RangeSetBuilder<Decoration>();
  for (const r of found) builder.add(r.from, r.to, r.value);
  return builder.finish();
}

/** Paréntesis, corchetes y llaves de colores según su nivel (como VS Code). */
export const bracketColors = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.decorations = build(update.view);
    }
  },
  { decorations: (v) => v.decorations },
);
