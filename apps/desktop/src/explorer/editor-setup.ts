import { HighlightStyle, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { openSearchPanel, search } from "@codemirror/search";
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";
import { bracketColors } from "./bracket-colors";
import { htmlTagColors } from "./html-tags";
import { createSearchWidget, openReplace } from "./search-widget";

/**
 * Colores del editor: tokens del tema (`styles.css`), así sigue al tema, al acento y al modo claro.
 * Los de resaltado (`--syn-*`) tienen su versión para fondo claro en `styles.css`.
 */
const C = {
  bg: "var(--color-navy-975)",
  panel: "var(--color-navy-900)",
  line: "var(--color-navy-800)",
  blue: "var(--color-electric-400)",
  blueDeep: "var(--color-electric-600)",
  ice: "var(--color-ice)",
  muted: "var(--syn-muted)",
  green: "var(--syn-green)",
  amber: "var(--syn-amber)",
  orange: "var(--syn-orange)",
  pink: "var(--syn-pink)",
  violet: "var(--syn-violet)",
  cyan: "var(--syn-cyan)",
  attr: "var(--syn-attr)",
  invalid: "var(--color-err)",
};

/** `color` con `pct` % de opacidad (los tokens son variables CSS: no se les puede sumar `55`). */
const alpha = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/**
 * Interfaz del editor. El fondo es transparente (se ven los tiburones de `TerminalBackdrop`);
 * el tamaño de letra sale de `--lenz-editor-font` (zoom).
 */
const theme = EditorView.theme(
  {
    "&": {
      color: C.ice,
      backgroundColor: "transparent",
      height: "100%",
      fontSize: "var(--lenz-editor-font, 13px)",
    },
    ".cm-scroller": {
      fontFamily: '"Geist Mono Variable", ui-monospace, monospace',
      lineHeight: "1.65",
    },
    ".cm-content": { caretColor: C.blue, padding: "10px 0" },
    ".cm-line": { padding: "0 18px 0 8px" },
    ".cm-gutterElement": { padding: "0 10px 0 14px !important" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: C.blue, borderLeftWidth: "2px" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: `${alpha(C.blueDeep, 33)} !important`,
    },
    ".cm-activeLine": { backgroundColor: `${alpha(C.panel, 33)}` },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: C.blue },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: `${alpha(C.muted, 53)}`,
      border: "none",
      borderRight: "none",
    },
    ".cm-foldPlaceholder": { backgroundColor: C.panel, border: "none", color: C.muted },
    ".cm-selectionMatch": { backgroundColor: `${alpha(C.blue, 13)}` },
    ".cm-matchingBracket": {
      backgroundColor: `${alpha(C.blue, 20)}`,
      outline: `1px solid ${alpha(C.blue, 53)}`,
    },
    ".cm-searchMatch": {
      backgroundColor: `${alpha(C.amber, 19)}`,
      outline: `1px solid ${alpha(C.amber, 33)}`,
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: `${alpha(C.amber, 53)}`,
      outline: `1px solid ${C.amber}`,
    },
    // El panel de búsqueda flota arriba a la derecha, como en VS Code.
    ".cm-panels": { backgroundColor: "transparent", color: C.ice, border: "none" },
    ".cm-panels.cm-panels-top": {
      position: "absolute",
      top: "6px",
      right: "18px",
      left: "auto",
      border: "none",
      zIndex: "20",
    },
    ".cm-tooltip": { backgroundColor: C.panel, border: `1px solid ${C.line}`, color: C.ice },
    // Etiquetas HTML por tipo, con sus < > (explorer/html-tags.ts). `!important` para ganarle al
    // color genérico de las etiquetas del resaltado.
    ".lenz-tag-structure, .lenz-tag-structure *": {
      color: `${C.pink} !important`,
      fontWeight: "600",
    },
    ".lenz-tag-meta, .lenz-tag-meta *": { color: `${C.amber} !important` },
    ".lenz-tag-section, .lenz-tag-section *": { color: `${C.blue} !important` },
    ".lenz-tag-text, .lenz-tag-text *": { color: `${C.cyan} !important` },
    ".lenz-tag-form, .lenz-tag-form *": { color: `${C.green} !important` },
    ".lenz-tag-custom, .lenz-tag-custom *": { color: `${C.orange} !important` },
    ".lenz-tag-other, .lenz-tag-other *": { color: `${C.violet} !important` },
    // Paréntesis de colores por nivel.
    ".lenz-bracket-0": { color: "var(--syn-bracket-0)" },
    ".lenz-bracket-1": { color: "var(--syn-bracket-1)" },
    ".lenz-bracket-2": { color: C.cyan },
    ".lenz-bracket-3": { color: "var(--syn-bracket-3)" },
  },
  { dark: true },
);

/**
 * Resaltado con la paleta de Lenz. Las palabras de control (`if`, `else`, `for`, `return`…) van
 * en un color propio para que se vea la estructura del código de un vistazo.
 */
const highlight = HighlightStyle.define([
  { tag: [t.controlKeyword], color: C.pink, fontWeight: "600" },
  { tag: [t.keyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: C.blue },
  { tag: [t.modifier, t.self], color: C.blue, fontStyle: "italic" },
  { tag: [t.string, t.special(t.string), t.character], color: C.green },
  { tag: [t.regexp, t.escape], color: C.cyan },
  { tag: [t.number, t.bool, t.null, t.atom], color: C.orange },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: C.muted,
    fontStyle: "italic",
  },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: C.amber },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: C.ice },
  { tag: [t.typeName, t.className, t.namespace], color: C.violet },
  { tag: [t.tagName], color: C.blue },
  { tag: [t.documentMeta, t.processingInstruction], color: C.violet, fontWeight: "bold" },
  { tag: [t.character], color: C.cyan },
  { tag: [t.angleBracket], color: `${alpha(C.muted, 80)}` },
  { tag: [t.attributeName], color: C.attr },
  { tag: [t.attributeValue], color: C.green },
  { tag: [t.propertyName], color: C.cyan },
  { tag: [t.operator, t.compareOperator, t.logicOperator], color: C.pink },
  { tag: [t.heading], color: C.blue, fontWeight: "bold" },
  { tag: [t.link, t.url], color: C.green, textDecoration: "underline" },
  { tag: [t.emphasis], fontStyle: "italic" },
  { tag: [t.strong], fontWeight: "bold" },
  { tag: [t.invalid], color: C.invalid },
]);

/** Textos de CodeMirror en español (ir a línea, plegado, avisos de reemplazo). */
const phrases = EditorState.phrases.of({
  "Go to line": "Ir a la línea",
  go: "ir",
  "replaced match on line $": "se reemplazó la coincidencia de la línea $",
  "replaced $ matches": "se reemplazaron $ coincidencias",
  "current match": "coincidencia actual",
  "on line": "en la línea",
  "Folded lines": "Líneas plegadas",
  "Unfolded lines": "Líneas desplegadas",
  to: "a",
  "folded code": "código plegado",
  unfold: "desplegar",
  "Fold line": "Plegar línea",
  "Unfold line": "Desplegar línea",
});

/** Ajuste de línea (Alt+Z), como en VS Code. */
export const wrapCompartment = new Compartment();
export const wrapExtension = (on: boolean): Extension => (on ? EditorView.lineWrapping : []);

type EditorHandlers = {
  onSave: () => void;
  /** `+1` acercar, `-1` alejar, `0` tamaño normal. */
  onZoom: (step: 1 | -1 | 0) => void;
  onToggleWrap: () => void;
};

/** Extensiones propias de Lenz para el editor. */
export function lenzEditorExtensions(handlers: EditorHandlers, wrap: boolean): Extension[] {
  const run = (f: () => void) => () => {
    f();
    return true;
  };
  return [
    theme,
    syntaxHighlighting(highlight),
    phrases,
    bracketColors,
    htmlTagColors,
    indentationMarkers({
      highlightActiveBlock: true,
      colors: {
        light: C.line,
        dark: `${alpha(C.line, 80)}`,
        activeLight: C.blue,
        activeDark: `${alpha(C.blue, 60)}`,
      },
    }),
    wrapCompartment.of(wrapExtension(wrap)),
    // El panel propio va con prioridad alta para reemplazar al de `basicSetup`.
    Prec.high(search({ top: true, createPanel: createSearchWidget })),
    Prec.high(
      keymap.of([
        { key: "Mod-s", preventDefault: true, run: run(handlers.onSave) },
        {
          key: "Mod-h",
          // En macOS Cmd+H oculta la app: se usa Cmd+Alt+F, como en VS Code.
          mac: "Mod-Alt-f",
          preventDefault: true,
          run: (view) => {
            openSearchPanel(view);
            // El panel se monta en el próximo cuadro.
            requestAnimationFrame(() => openReplace(view));
            return true;
          },
        },
        { key: "Mod-=", preventDefault: true, run: run(() => handlers.onZoom(1)) },
        { key: "Mod-+", preventDefault: true, run: run(() => handlers.onZoom(1)) },
        { key: "Mod--", preventDefault: true, run: run(() => handlers.onZoom(-1)) },
        { key: "Mod-0", preventDefault: true, run: run(() => handlers.onZoom(0)) },
        { key: "Alt-z", preventDefault: true, run: run(handlers.onToggleWrap) },
      ]),
    ),
  ];
}

/** Lenguaje según el nombre del archivo (se carga a demanda), o `null` para texto plano. */
export async function languageFor(fileName: string): Promise<Extension | null> {
  const description = LanguageDescription.matchFilename(languages, fileName);
  if (!description) return null;
  // Markdown con las extensiones de GitHub (listas de tareas `- [ ]`, tachado, tablas): la carga de
  // `language-data` usa CommonMark puro y el formato en vivo no vería los checks.
  if (description.name === "Markdown") {
    try {
      const { markdown, markdownLanguage } = await import("@codemirror/lang-markdown");
      return markdown({ base: markdownLanguage, codeLanguages: languages });
    } catch {
      return null;
    }
  }
  try {
    return await description.load();
  } catch {
    return null;
  }
}
