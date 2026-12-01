import { isMac } from "./platform";

/**
 * Atajos de teclado de Lenz. Cada acción tiene una combinación por defecto y el usuario
 * puede cambiarla en Ajustes > Atajos (se guarda en los ajustes del daemon).
 * `mod` es Cmd en macOS y Ctrl en Windows: nunca se fija Ctrl.
 */

export type ShortcutAction =
  | "viewTerminal"
  | "viewCanvas"
  | "viewNotes"
  | "viewBoard"
  | "openSettings"
  | "newTerminal"
  | "newTask"
  | "group"
  | "undo"
  | "redo"
  | "terminalNew"
  | "terminalClose"
  | "terminalNext"
  | "terminalPrevious"
  | "terminalExplorer"
  | "terminalFind"
  | "notesQuickOpen"
  | "notesNew"
  | "notesGraph"
  | "notesTask"
  | "notesHighlight";

export type Binding = { mod: boolean; shift: boolean; alt: boolean; key: string };

export type ShortcutScope = "global" | "terminal" | "canvas" | "notes";

const bind = (key: string, mods: Partial<Omit<Binding, "key">> = {}): Binding => ({
  mod: false,
  shift: false,
  alt: false,
  ...mods,
  key,
});

/**
 * Acciones en el orden de Ajustes. `global` funciona en toda la app y `terminal` en la vista
 * Terminal: las dos exigen Mod o Alt, porque sin modificador la tecla es de lo que se escribe.
 *
 * En la vista Terminal, Windows suma Shift: `Ctrl+T/W` son teclas que usan los programas de la
 * terminal (borrar palabra, avanzar un carácter…). En macOS Cmd nunca llega a la terminal.
 * Para cambiar de pestaña, `Ctrl+Tab` en Windows y `Cmd+Alt+←/→` en macOS (Cmd+Tab es del sistema).
 */
export const SHORTCUTS: readonly {
  action: ShortcutAction;
  scope: ShortcutScope;
  binding: Binding;
}[] = [
  { action: "viewTerminal", scope: "global", binding: bind("1", { mod: true }) },
  { action: "viewCanvas", scope: "global", binding: bind("2", { mod: true }) },
  { action: "viewNotes", scope: "global", binding: bind("3", { mod: true }) },
  { action: "viewBoard", scope: "global", binding: bind("4", { mod: true }) },
  { action: "openSettings", scope: "global", binding: bind(",", { mod: true }) },
  { action: "terminalNew", scope: "terminal", binding: bind("t", { mod: true, shift: !isMac }) },
  { action: "terminalClose", scope: "terminal", binding: bind("w", { mod: true, shift: !isMac }) },
  {
    action: "terminalNext",
    scope: "terminal",
    binding: isMac ? bind("ArrowRight", { mod: true, alt: true }) : bind("Tab", { mod: true }),
  },
  {
    action: "terminalPrevious",
    scope: "terminal",
    binding: isMac
      ? bind("ArrowLeft", { mod: true, alt: true })
      : bind("Tab", { mod: true, shift: true }),
  },
  { action: "terminalExplorer", scope: "terminal", binding: bind("e", { mod: true, shift: true }) },
  // `Ctrl+F` es de la terminal en Windows (avanzar un carácter): ahí lleva Shift, como los demás.
  { action: "terminalFind", scope: "terminal", binding: bind("f", { mod: true, shift: !isMac }) },
  // En la vista Notas no hay terminal debajo: Mod sin Shift, como en Obsidian.
  { action: "notesQuickOpen", scope: "notes", binding: bind("o", { mod: true }) },
  { action: "notesNew", scope: "notes", binding: bind("n", { mod: true }) },
  { action: "notesGraph", scope: "notes", binding: bind("g", { mod: true }) },
  { action: "notesTask", scope: "notes", binding: bind("l", { mod: true }) },
  { action: "notesHighlight", scope: "notes", binding: bind("h", { mod: true, shift: true }) },
  { action: "newTerminal", scope: "canvas", binding: bind("t") },
  { action: "newTask", scope: "canvas", binding: bind("a") },
  { action: "group", scope: "canvas", binding: bind("g") },
  { action: "undo", scope: "canvas", binding: bind("z", { mod: true }) },
  { action: "redo", scope: "canvas", binding: bind("z", { mod: true, shift: true }) },
];

const SHORTCUT_ACTIONS = SHORTCUTS.map((s) => s.action);

export type ShortcutMap = Partial<Record<ShortcutAction, Binding>>;

export const defaultBinding = (action: ShortcutAction): Binding =>
  (SHORTCUTS.find((s) => s.action === action) as (typeof SHORTCUTS)[number]).binding;

export const bindingFor = (custom: ShortcutMap, action: ShortcutAction): Binding =>
  custom[action] ?? defaultBinding(action);

export const sameBinding = (a: Binding, b: Binding) =>
  a.mod === b.mod && a.shift === b.shift && a.alt === b.alt && a.key === b.key;

const MODIFIER_KEYS = new Set(["Control", "Meta", "Shift", "Alt", "AltGraph", "CapsLock", "OS"]);

/**
 * Tecla del evento normalizada. Letras y números salen del código físico (`KeyZ`, `Digit1`)
 * para que Shift o la distribución del teclado no los cambien; el resto, de `e.key`.
 */
export function eventKey(e: Pick<KeyboardEvent, "key" | "code">): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  if (e.key.length === 1) return e.key.toLowerCase();
  return e.key;
}

type KeyLike = Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">;

/** La combinación que forma un evento de teclado, o `null` si solo se pulsó un modificador. */
export function bindingFromEvent(e: KeyLike): Binding | null {
  const key = eventKey(e);
  if (!key) return null;
  return { mod: isMac ? e.metaKey : e.ctrlKey, shift: e.shiftKey, alt: e.altKey, key };
}

/** ¿El evento es exactamente esta combinación? (El otro modificador de sistema no debe estar.) */
export function matches(e: KeyLike, binding: Binding): boolean {
  const other = isMac ? e.ctrlKey : e.metaKey;
  if (other) return false;
  const pressed = bindingFromEvent(e);
  return pressed !== null && sameBinding(pressed, binding);
}

/** Combinaciones que no se pueden asignar: copiar, pegar, cortar y seleccionar todo. */
const RESERVED = ["c", "v", "x", "a"].map((key) => bind(key, { mod: true }));

export type BindingProblem = "needsModifier" | "reserved" | { takenBy: ShortcutAction };

/** Por qué no se puede usar `binding` para `action`, o `null` si se puede. */
export function bindingProblem(
  custom: ShortcutMap,
  action: ShortcutAction,
  binding: Binding,
): BindingProblem | null {
  const scope = SHORTCUTS.find((s) => s.action === action)?.scope;
  if (scope !== "canvas" && !binding.mod && !binding.alt) return "needsModifier";
  if (RESERVED.some((r) => sameBinding(r, binding))) return "reserved";
  const taken = SHORTCUT_ACTIONS.find(
    (other) => other !== action && sameBinding(bindingFor(custom, other), binding),
  );
  return taken ? { takenBy: taken } : null;
}

const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  Enter: "↵",
  Backspace: "⌫",
  Delete: "Del",
};

/** Teclas para mostrar, p. ej. `["⌘", "⇧", "Z"]` o `["Ctrl", "Shift", "Z"]`. */
export function bindingKeys(binding: Binding): string[] {
  const keys: string[] = [];
  if (binding.mod) keys.push(isMac ? "⌘" : "Ctrl");
  if (binding.alt) keys.push(isMac ? "⌥" : "Alt");
  if (binding.shift) keys.push(isMac ? "⇧" : "Shift");
  const name = KEY_NAMES[binding.key] ?? binding.key;
  keys.push(name.length === 1 ? name.toUpperCase() : name);
  return keys;
}

/** Texto corto para tooltips: `⌘⇧Z` en macOS, `Ctrl Shift Z` en Windows. */
export const bindingLabel = (binding: Binding) => bindingKeys(binding).join(isMac ? "" : " ");

/** Lee los atajos guardados; descarta lo que no sirva. */
export function parseShortcuts(raw: unknown): ShortcutMap {
  if (!raw || typeof raw !== "object") return {};
  const out: ShortcutMap = {};
  for (const action of SHORTCUT_ACTIONS) {
    const b = (raw as Record<string, unknown>)[action];
    if (!b || typeof b !== "object") continue;
    const { mod, shift, alt, key } = b as Record<string, unknown>;
    if (typeof key !== "string" || !key || key.length > 20) continue;
    out[action] = { mod: mod === true, shift: shift === true, alt: alt === true, key };
  }
  return out;
}

/** Atajo que crea cada tipo de nodo en el lienzo (los paneles nuevos no tienen tecla propia). */
export const KIND_ACTION: Partial<Record<string, ShortcutAction>> = {
  terminal: "newTerminal",
  task: "newTask",
};
