import { type ComponentType, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { type SettingsSectionId, useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { fieldClass } from "./SettingsControls";
import { AboutSection } from "./sections/AboutSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import { CanvasSection } from "./sections/CanvasSection";
import { CommandsSection } from "./sections/CommandsSection";
import { DpaSection } from "./sections/DpaSection";
import { GeneralSection } from "./sections/GeneralSection";
import { NotesSection } from "./sections/NotesSection";
import { ProvidersSection } from "./sections/ProvidersSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { SkillsSection } from "./sections/SkillsSection";
import { TerminalSection } from "./sections/TerminalSection";

type SectionId = SettingsSectionId;

type Category = "app" | "agents" | "workspace" | "integrations" | "info";

/** Las secciones, agrupadas por categoría en la lista (en este orden). */
const SECTIONS: { id: SectionId; category: Category; Component: ComponentType }[] = [
  { id: "general", category: "app", Component: GeneralSection },
  { id: "appearance", category: "app", Component: AppearanceSection },
  { id: "shortcuts", category: "app", Component: ShortcutsSection },
  { id: "providers", category: "agents", Component: ProvidersSection },
  { id: "skills", category: "agents", Component: SkillsSection },
  { id: "commands", category: "agents", Component: CommandsSection },
  { id: "terminal", category: "workspace", Component: TerminalSection },
  { id: "canvas", category: "workspace", Component: CanvasSection },
  { id: "notes", category: "workspace", Component: NotesSection },
  { id: "dpa", category: "integrations", Component: DpaSection },
  { id: "about", category: "info", Component: AboutSection },
];

const CATEGORIES: Category[] = ["app", "agents", "workspace", "integrations", "info"];

/**
 * Contenido de Ajustes: lista de secciones a la izquierda y la sección elegida a la derecha.
 * Se van conectando al daemon sección por sección.
 */
export function SettingsScreen() {
  const t = useT();
  const sectionId = useSettingsDialog((s) => s.section);
  const setSectionId = useSettingsDialog((s) => s.setSection);
  const [query, setQuery] = useState("");
  const profileCount = useSettingsStore((s) => s.settings.profiles.length);
  const badge = (id: SectionId) => (id === "providers" ? String(profileCount) : null);

  const label = (id: SectionId) => t.settings.sections[id];
  const q = query.trim().toLowerCase();
  const visible = q ? SECTIONS.filter((s) => label(s.id).toLowerCase().includes(q)) : SECTIONS;
  const Current = (SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0])?.Component;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[232px] flex-none flex-col gap-3.5 border-navy-800 border-r bg-navy-975 py-6 pr-3 pl-4">
        <h1 className="m-0 mx-2 font-semibold text-xl tracking-[-0.02em]">{t.settings.title}</h1>
        <div className="relative">
          <label htmlFor="settings-search" className="sr-only">
            {t.settings.search}
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ice/60" />
          <input
            id="settings-search"
            type="search"
            placeholder={t.settings.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${fieldClass} w-full pl-[30px]`}
          />
        </div>
        <nav
          aria-label={t.settings.sectionsNav}
          className="lenz-scroll -mr-3 flex min-h-0 flex-col overflow-y-auto pr-3"
        >
          {CATEGORIES.map((category) => {
            const items = visible.filter((s) => s.category === category);
            if (items.length === 0) return null;
            return (
              // Cada categoría, separada por una línea de la anterior.
              <section
                key={category}
                aria-labelledby={`settings-category-${category}`}
                className="flex flex-col gap-0.5 border-navy-800 border-t py-3 first:border-t-0 first:pt-0"
              >
                <h2
                  id={`settings-category-${category}`}
                  className="m-0 mb-1 px-2.5 font-medium text-caption text-ice/45 uppercase tracking-[0.08em]"
                >
                  {t.settings.categories[category]}
                </h2>
                {items.map((s) => {
                  const on = s.id === sectionId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-current={on ? "page" : undefined}
                      onClick={() => setSectionId(s.id)}
                      className={`flex min-h-9 cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-body transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "bg-electric-400/12 text-electric-400" : "bg-transparent text-ice/70 hover:bg-navy-900 hover:text-ice"}`}
                    >
                      <span>{label(s.id)}</span>
                      {badge(s.id) && (
                        <span className="text-caption text-ice/60 tabular-nums">{badge(s.id)}</span>
                      )}
                    </button>
                  );
                })}
              </section>
            );
          })}
        </nav>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto px-10 pt-7 pb-12 [scrollbar-width:thin]">
        <div className="max-w-[760px]">{Current && <Current />}</div>
      </div>
    </div>
  );
}
