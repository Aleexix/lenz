import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import { t } from "@/i18n/i18n";
import { isMac } from "@/lib/platform";

/** Cuántas coincidencias hay y en cuál está el cursor (`3 de 12`). */
export function countMatches(
  view: EditorView,
  limit = 10_000,
): { current: number; total: number; capped: boolean } | null {
  const query = getSearchQuery(view.state);
  if (!query.valid || !query.search) return null;
  const cursor = query.getCursor(view.state);
  const head = view.state.selection.main.from;
  let total = 0;
  let current = 0;
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++;
    if (next.value.from <= head) current = total;
    if (total >= limit) return { current, total, capped: true };
  }
  return { current, total, capped: false };
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & {
    className?: string;
    dataset?: Record<string, string>;
  },
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  const { dataset, ...rest } = props;
  Object.assign(node, rest);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children);
  return node;
};

/**
 * Panel de buscar y reemplazar estilo VS Code: un cuadro flotante arriba a la derecha con las
 * opciones como íconos, contador de coincidencias y la fila de reemplazo desplegable.
 * Reemplaza al panel por defecto de CodeMirror (`search({ createPanel })`).
 */
export function createSearchWidget(view: EditorView): Panel {
  const m = t().explorer.find;
  const initial = getSearchQuery(view.state);
  let replaceOpen = initial.replace !== "";

  const find = el("input", {
    className: "lenz-sw-input",
    placeholder: m.find,
    value: initial.search,
    ariaLabel: m.find,
    dataset: { main: "" },
  });
  find.setAttribute("main-field", "true");
  const replace = el("input", {
    className: "lenz-sw-input",
    placeholder: m.replace,
    value: initial.replace,
    ariaLabel: m.replace,
  });

  const toggle = (label: string, title: string, on: boolean) => {
    const button = el("button", { type: "button", className: "lenz-sw-toggle", title }, label);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", title);
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      commit();
    });
    return button;
  };
  const caseBtn = toggle("Aa", m.matchCase, initial.caseSensitive);
  const wordBtn = toggle("ab", m.wholeWord, initial.wholeWord);
  const regexBtn = toggle(".*", m.regexp, initial.regexp);
  const pressed = (b: HTMLButtonElement) => b.getAttribute("aria-pressed") === "true";

  const action = (label: string, title: string, run: () => void, wide = false) => {
    const button = el(
      "button",
      { type: "button", className: wide ? "lenz-sw-action lenz-sw-wide" : "lenz-sw-action", title },
      label,
    );
    button.setAttribute("aria-label", title);
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", run);
    return button;
  };

  const count = el("span", { className: "lenz-sw-count" });
  count.setAttribute("aria-live", "polite");

  const expand = el("button", { type: "button", className: "lenz-sw-expand" }, "▸");
  const replaceRow = el("div", { className: "lenz-sw-row" });

  const commit = () => {
    const query = new SearchQuery({
      search: find.value,
      replace: replace.value,
      caseSensitive: pressed(caseBtn),
      wholeWord: pressed(wordBtn),
      regexp: pressed(regexBtn),
    });
    if (!query.eq(getSearchQuery(view.state))) {
      view.dispatch({ effects: setSearchQuery.of(query) });
    }
  };

  const updateCount = () => {
    const status = countMatches(view);
    count.textContent = !status
      ? ""
      : status.total === 0
        ? m.noResults
        : m.count(
            status.current ? String(status.current) : "–",
            `${status.total}${status.capped ? "+" : ""}`,
          );
    count.classList.toggle("lenz-sw-none", status?.total === 0);
  };

  const setReplaceOpen = (open: boolean) => {
    replaceOpen = open;
    replaceRow.hidden = !open;
    expand.textContent = open ? "▾" : "▸";
    expand.title = open ? m.hideReplace : m.showReplace(isMac ? "⌘⌥F" : "Ctrl H");
    expand.setAttribute("aria-expanded", String(open));
  };
  expand.addEventListener("mousedown", (e) => e.preventDefault());
  expand.addEventListener("click", () => {
    setReplaceOpen(!replaceOpen);
    if (replaceOpen) replace.focus();
  });

  const close = () => {
    closeSearchPanel(view);
    view.focus();
  };

  find.addEventListener("input", commit);
  replace.addEventListener("input", commit);
  find.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      (e.shiftKey ? findPrevious : findNext)(view);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
  replace.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      (e.ctrlKey || e.metaKey ? replaceAll : replaceNext)(view);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });

  replaceRow.append(
    replace,
    action("⇄", m.replaceOne, () => replaceNext(view)),
    action(m.all, m.replaceAll(isMac ? "⌘↵" : "Ctrl ↵"), () => replaceAll(view), true),
  );
  const findRow = el(
    "div",
    { className: "lenz-sw-row" },
    el("div", { className: "lenz-sw-field" }, find, caseBtn, wordBtn, regexBtn),
    count,
    action("↑", m.previous, () => findPrevious(view)),
    action("↓", m.next, () => findNext(view)),
    action("✕", m.close, close),
  );
  const dom = el(
    "div",
    { className: "lenz-sw" },
    expand,
    el("div", { className: "lenz-sw-rows" }, findRow, replaceRow),
  );
  dom.setAttribute("role", "search");
  setReplaceOpen(replaceOpen);
  updateCount();

  return {
    dom,
    top: true,
    mount: () => {
      find.focus();
      find.select();
    },
    update: (update: ViewUpdate) => {
      const query = getSearchQuery(update.state);
      if (!query.eq(getSearchQuery(update.startState)) && document.activeElement !== find) {
        find.value = query.search;
        replace.value = query.replace;
      }
      if (update.docChanged || update.selectionSet || update.transactions.length) updateCount();
    },
  };
}

/** Abre el panel con la fila de reemplazo visible (Ctrl+H). */
export function openReplace(view: EditorView): boolean {
  const panel = view.dom.querySelector<HTMLElement>(".lenz-sw");
  const expand = panel?.querySelector<HTMLButtonElement>(".lenz-sw-expand");
  if (expand && expand.getAttribute("aria-expanded") !== "true") expand.click();
  panel?.querySelectorAll<HTMLInputElement>(".lenz-sw-input")[1]?.focus();
  return Boolean(panel);
}
