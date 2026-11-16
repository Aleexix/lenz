import { isMac } from "@/lib/platform";
import { SectionHeader } from "../SettingsControls";

const MOD = isMac ? "⌘" : "Ctrl";

const SHORTCUTS: { label: string; keys: string[] }[] = [
  { label: "Vista Terminal", keys: [MOD, "1"] },
  { label: "Vista Lienzo", keys: [MOD, "2"] },
  { label: "Abrir Ajustes", keys: [MOD, ","] },
  { label: "Nueva terminal (en el lienzo)", keys: ["T"] },
  { label: "Nueva tarea", keys: ["A"] },
  { label: "Nueva nota", keys: ["N"] },
  { label: "Agrupar selección", keys: ["G"] },
];

/** Atajos de teclado (solo lectura por ahora). */
export function ShortcutsSection() {
  return (
    <section>
      <SectionHeader title="Atajos de teclado" description="Los atajos que ya funcionan en Lenz." />
      {SHORTCUTS.map((s) => (
        <div
          key={s.label}
          className="flex items-center justify-between gap-4 border-electric-400/10 border-b py-[11px] last:border-b-0"
        >
          <span className="text-[13.5px]">{s.label}</span>
          <span className="flex gap-1">
            {s.keys.map((k) => (
              <kbd
                key={k}
                className="min-w-[22px] rounded-md border border-electric-400/30 border-b-2 bg-navy-900 px-[7px] py-[3px] text-center font-mono text-[11.5px]"
              >
                {k}
              </kbd>
            ))}
          </span>
        </div>
      ))}
    </section>
  );
}
