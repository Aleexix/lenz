import { type ComponentType, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { type SettingsSectionId, useSettingsDialog } from "@/stores/settings-dialog-store";
import { useSettingsStore } from "@/stores/settings-store";
import { fieldClass } from "./SettingsControls";
import { AboutSection } from "./sections/AboutSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import { CanvasSection } from "./sections/CanvasSection";
import { GeneralSection } from "./sections/GeneralSection";
import { NotesSection } from "./sections/NotesSection";
import { ProvidersSection } from "./sections/ProvidersSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { SkillsSection } from "./sections/SkillsSection";
import { TerminalSection } from "./sections/TerminalSection";

type SectionId = SettingsSectionId;

const SECTIONS: { id: SectionId; Component: ComponentType }[] = [
  { id: "general", Component: GeneralSection },
  { id: "appearance", Component: AppearanceSection },
  { id: "providers", Component: ProvidersSection },
  { id: "skills", Component: SkillsSection },
  { id: "terminal", Component: TerminalSection },
  { id: "canvas", Component: CanvasSection },
  { id: "notes", Component: NotesSection },
  { id: "shortcuts", Component: ShortcutsSection },
  { id: "about", Component: AboutSection },
];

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
        <nav aria-label={t.settings.sectionsNav} className="flex flex-col gap-0.5">
          {visible.map((s) => {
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
        </nav>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto px-10 pt-7 pb-12 [scrollbar-width:thin]">
        <div className="max-w-[760px]">{Current && <Current />}</div>
      </div>
    </div>
  );
}
