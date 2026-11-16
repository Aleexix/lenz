import { useState } from "react";
import { SectionHeader, SelectField, SettingRow, Stepper, Toggle } from "../SettingsControls";

const ZOOMS = [
  { value: "50", label: "50 %" },
  { value: "60", label: "60 %" },
  { value: "75", label: "75 %" },
] as const;

/** Lienzo: rendimiento y ayudas visuales. */
export function CanvasSection() {
  const [liveTerminals, setLiveTerminals] = useState(8);
  const [minZoom, setMinZoom] = useState("60");
  const [snap, setSnap] = useState(true);
  const [minimap, setMinimap] = useState(false);
  const [usage, setUsage] = useState(true);

  return (
    <section>
      <SectionHeader
        title="Lienzo"
        description="Rendimiento y ayudas visuales del lienzo infinito."
      />
      <SettingRow
        label="Terminales en vivo a la vez"
        description="Las demás se ven como vista previa liviana hasta que te acercas."
      >
        <Stepper
          label="Terminales en vivo"
          value={liveTerminals}
          min={2}
          max={16}
          onChange={setLiveTerminals}
        />
      </SettingRow>
      <SettingRow label="Zoom mínimo para terminal en vivo" htmlFor="settings-min-zoom">
        <SelectField
          id="settings-min-zoom"
          options={ZOOMS}
          value={minZoom}
          onChange={setMinZoom}
          className="w-[120px]"
        />
      </SettingRow>
      <SettingRow label="Ajustar a la cuadrícula" description="Los nodos se alinean al moverlos.">
        <Toggle checked={snap} onChange={setSnap} label="Ajustar a la cuadrícula" />
      </SettingRow>
      <SettingRow label="Minimapa">
        <Toggle checked={minimap} onChange={setMinimap} label="Minimapa" />
      </SettingRow>
      <SettingRow
        label="Mostrar uso de agentes"
        description="Tokens y límites del plan en la esquina del lienzo."
      >
        <Toggle checked={usage} onChange={setUsage} label="Mostrar uso de agentes" />
      </SettingRow>
    </section>
  );
}
