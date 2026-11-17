import { useSettingsStore } from "@/stores/settings-store";
import { type Binding, bindingFor, bindingLabel, matches, type ShortcutAction } from "./shortcuts";

/** Combinación actual de una acción (la del usuario o la de siempre). Se repinta si cambia. */
export function useBinding(action: ShortcutAction): Binding {
  return useSettingsStore((s) => bindingFor(s.settings.shortcuts, action));
}

/** Texto de la combinación actual, para tooltips y botones. */
export function useShortcutLabel(action: ShortcutAction): string {
  return bindingLabel(useBinding(action));
}

/** ¿El evento es el atajo de `action`? Lee los ajustes al momento (para handlers de teclado). */
export function isShortcut(e: KeyboardEvent, action: ShortcutAction): boolean {
  return matches(e, bindingFor(useSettingsStore.getState().settings.shortcuts, action));
}

/** Para listas: devuelve el texto de cualquier acción con los atajos actuales. */
export function useShortcutLabels(): (action: ShortcutAction) => string {
  const custom = useSettingsStore((s) => s.settings.shortcuts);
  return (action) => bindingLabel(bindingFor(custom, action));
}
