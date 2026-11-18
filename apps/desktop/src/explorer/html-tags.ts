import { syntaxTree } from "@codemirror/language";
import { type Range, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/**
 * Etiquetas HTML de colores según su tipo (estructura, metadatos, secciones, texto, formularios
 * y multimedia, componentes propios), junto con sus `<` `>`. Ayuda a ver de un vistazo cómo está
 * armada la página. Solo actúa donde hay etiquetas (HTML, Vue, Svelte, XML…).
 */

export type TagKind = "structure" | "meta" | "section" | "text" | "form" | "custom" | "other";

const KINDS: Record<Exclude<TagKind, "custom" | "other">, string[]> = {
  structure: ["html", "head", "body"],
  meta: ["meta", "title", "link", "base", "script", "style", "noscript", "template"],
  section: [
    "div",
    "section",
    "header",
    "footer",
    "main",
    "nav",
    "aside",
    "article",
    "dialog",
    "details",
    "summary",
  ],
  text: [
    "p",
    "span",
    "a",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "small",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "br",
    "hr",
    "label",
  ],
  form: [
    "form",
    "input",
    "button",
    "select",
    "option",
    "textarea",
    "fieldset",
    "legend",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "td",
    "th",
    "img",
    "picture",
    "video",
    "audio",
    "source",
    "svg",
    "canvas",
    "iframe",
    "figure",
    "figcaption",
  ],
};

const BY_NAME = new Map<string, TagKind>(
  Object.entries(KINDS).flatMap(([kind, names]) => names.map((n) => [n, kind as TagKind])),
);

/** Tipo de una etiqueta por su nombre. Con guion o mayúscula inicial: componente propio. */
export function tagKind(name: string): TagKind {
  const known = BY_NAME.get(name.toLowerCase());
  if (known) return known;
  if (name.includes("-") || /^[A-Z]/.test(name)) return "custom";
  return "other";
}

const marks = new Map<TagKind, Decoration>(
  (["structure", "meta", "section", "text", "form", "custom", "other"] as TagKind[]).map((k) => [
    k,
    Decoration.mark({ class: `lenz-tag-${k}` }),
  ]),
);

/** Nodos de una etiqueta en el árbol de lezer-html. */
const TAG_NODES = new Set(["OpenTag", "CloseTag", "SelfClosingTag", "MismatchedCloseTag"]);
/** Las piezas que se pintan del color de la etiqueta: su nombre y sus `<` `</` `>` `/>`. */
const PAINTED = new Set(["TagName", "StartTag", "StartCloseTag", "EndTag", "SelfCloseEndTag"]);

function build(view: EditorView): DecorationSet {
  const found: Range<Decoration>[] = [];
  const tree = syntaxTree(view.state);
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        if (!TAG_NODES.has(node.name)) return;
        const nameNode = node.node.getChild("TagName");
        const kind = nameNode
          ? tagKind(view.state.doc.sliceString(nameNode.from, nameNode.to))
          : "other";
        const mark = marks.get(kind);
        if (!mark) return false;
        for (let child = node.node.firstChild; child; child = child.nextSibling) {
          if (PAINTED.has(child.name) && child.to > child.from) {
            found.push(mark.range(child.from, child.to));
          }
        }
        return false;
      },
    });
  }
  found.sort((a, b) => a.from - b.from);
  const builder = new RangeSetBuilder<Decoration>();
  for (const r of found) builder.add(r.from, r.to, r.value);
  return builder.finish();
}

export const htmlTagColors = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = build(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);
