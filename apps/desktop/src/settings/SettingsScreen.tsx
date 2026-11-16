import { type ComponentType, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { fieldClass } from "./SettingsControls";
import { AboutSection } from "./sections/AboutSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import { CanvasSection } from "./sections/CanvasSection";
import { GeneralSection } from "./sections/GeneralSection";
import { ProvidersSection } from "./sections/ProvidersSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { TerminalSection } from "./sections/TerminalSection";

type Section = { id: string; label: string; badge?: string; Component: ComponentType };

const SECTIONS: Section[] = [
  { id: "general", label: "General", Component: GeneralSection },
  { id: "appearance", label: "Apariencia", Component: AppearanceSection },
  { id: "providers", label: "Proveedores", badge: "4", Component: ProvidersSection },
  { id: "terminal", label: "Terminal", Component: TerminalSection },
  { id: "canvas", label: "Lienzo", Component: CanvasSection },
  { id: "shortcuts", label: "Atajos", Component: ShortcutsSection },
  { id: "about", label: "Acerca de", Component: AboutSection },
];

/**
 * Pantalla de Ajustes: lista de secciones a la izquierda y la sección elegida a la derecha.
 * Por ahora los valores viven solo en la UI; se irán conectando al daemon sección por sección.
 */
export function SettingsScreen() {
  const [sectionId, setSectionId] = useState("general");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const visible = q ? SECTIONS.filter((s) => s.label.toLowerCase().includes(q)) : SECTIONS;
  const Current = (SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0])?.Component;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[232px] flex-none flex-col gap-3.5 border-electric-400/10 border-r py-6 pr-3 pl-4">
        <h1 className="m-0 mx-2 font-semibold text-xl tracking-[-0.02em]">Ajustes</h1>
        <div className="relative">
          <label htmlFor="settings-search" className="sr-only">
            Buscar ajuste
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ice/55" />
          <input
            id="settings-search"
            type="search"
            placeholder="Buscar ajuste"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${fieldClass} w-full pl-[30px]`}
          />
        </div>
        <nav aria-label="Secciones de ajustes" className="flex flex-col gap-0.5">
          {visible.map((s) => {
            const on = s.id === sectionId;
            return (
              <button
                key={s.id}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => setSectionId(s.id)}
                className={`flex min-h-9 cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13.5px] transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "bg-electric-400/12 text-electric-400" : "bg-transparent text-ice/70 hover:bg-navy-900 hover:text-ice"}`}
              >
                <span>{s.label}</span>
                {s.badge && <span className="font-mono text-[10.5px] text-ice/50">{s.badge}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto px-10 pt-7 pb-12">
        <div className="max-w-[760px]">{Current && <Current />}</div>
      </div>
    </div>
  );
}
