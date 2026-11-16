import { useState } from "react";
import { isMac } from "@/lib/platform";
import {
  SectionHeader,
  Segmented,
  SelectField,
  SettingRow,
  Stepper,
  Toggle,
} from "../SettingsControls";

const SHELLS = isMac
  ? [
      { value: "zsh", label: "zsh" },
      { value: "bash", label: "bash" },
    ]
  : [
      { value: "powershell", label: "PowerShell" },
      { value: "cmd", label: "Símbolo del sistema" },
      { value: "gitbash", label: "Git Bash" },
    ];

const CURSORS = [
  { value: "block", label: "Bloque" },
  { value: "bar", label: "Barra" },
  { value: "underline", label: "Subrayado" },
] as const;

type CursorStyle = (typeof CURSORS)[number]["value"];

/** Terminal: shell, fuente, cursor e historial de las terminales nuevas. */
export function TerminalSection() {
  const [shell, setShell] = useState(SHELLS[0]?.value ?? "");
  const [fontSize, setFontSize] = useState(13);
  const [cursor, setCursor] = useState<CursorStyle>("bar");
  const [scrollback, setScrollback] = useState(5000);
  const [copyOnSelect, setCopyOnSelect] = useState(false);

  return (
    <section>
      <SectionHeader
        title="Terminal"
        description="Aplica a las terminales nuevas. Las abiertas siguen vivas en el daemon."
      />

      <div
        aria-hidden="true"
        className="mb-1 rounded-[10px] border border-electric-400/20 bg-navy-975 px-4 py-3.5 font-mono leading-[1.55]"
        style={{ fontSize }}
      >
        <div>
          <span className="text-ok">~/lenz</span> <span className="text-electric-400">main</span> $
          claude
        </div>
        <div className="text-ice/60">Leyendo el repo… 128 archivos</div>
        <div>
          <span className="text-warn">?</span> ¿Aplico los cambios en{" "}
          <span className="text-electric-400">src/canvas</span>?{" "}
          <span className="inline-block h-[1.1em] w-[0.6em] bg-ice align-text-bottom" />
        </div>
      </div>

      <SettingRow
        label="Shell por defecto"
        description={
          isMac ? "La shell de las terminales nuevas." : "En macOS la opción por defecto es zsh."
        }
        htmlFor="settings-shell"
      >
        <SelectField id="settings-shell" options={SHELLS} value={shell} onChange={setShell} />
      </SettingRow>
      <SettingRow
        label="Tamaño de fuente"
        description="Geist Mono. La vista previa de arriba cambia al instante."
      >
        <Stepper
          label="Tamaño de fuente"
          value={fontSize}
          min={10}
          max={20}
          format={(v) => `${v}px`}
          onChange={setFontSize}
        />
      </SettingRow>
      <SettingRow label="Cursor">
        <Segmented label="Cursor" options={CURSORS} value={cursor} onChange={setCursor} />
      </SettingRow>
      <SettingRow
        label="Líneas de historial"
        description="Cuánto puedes subir dentro de cada terminal."
      >
        <Stepper
          label="Líneas de historial"
          value={scrollback}
          min={1000}
          max={20000}
          step={1000}
          onChange={setScrollback}
        />
      </SettingRow>
      <SettingRow
        label="Copiar al seleccionar"
        description="Lo seleccionado pasa al portapapeles sin copiar a mano."
      >
        <Toggle checked={copyOnSelect} onChange={setCopyOnSelect} label="Copiar al seleccionar" />
      </SettingRow>
    </section>
  );
}
