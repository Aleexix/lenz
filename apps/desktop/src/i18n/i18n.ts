import type { Language } from "@/settings/persistence";
import { useSettingsStore } from "@/stores/settings-store";
import { en } from "./en";
import { es, type Messages } from "./es";

export type { Messages };

const MESSAGES: Record<Language, Messages> = { es, en };

/** Idiomas que se pueden elegir en Ajustes. */
export const LANGUAGES: readonly { value: Language; label: string; hint: string }[] = [
  { value: "es", label: "Español", hint: "ES" },
  { value: "en", label: "English", hint: "EN" },
];

/** Textos del idioma elegido. El componente se vuelve a pintar cuando cambia el idioma. */
export function useT(): Messages {
  return MESSAGES[useSettingsStore((s) => s.settings.language)];
}

/** Textos del idioma elegido, fuera de React (stores, utilidades). */
export function t(): Messages {
  return MESSAGES[useSettingsStore.getState().settings.language];
}
