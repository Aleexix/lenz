import { useT } from "@/i18n/i18n";
import { useSettingsStore } from "@/stores/settings-store";
import { LIVE_ZOOMS, TERMINAL_LIMITS } from "../persistence";
import { SectionHeader, SelectField, SettingRow, Stepper, Toggle } from "../SettingsControls";

/** Lienzo: rendimiento (terminales en vivo) y ayudas visuales. Se aplica al instante. */
export function CanvasSection() {
  const t = useT();
  const c = t.settings.canvas;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const zooms = LIVE_ZOOMS.map((z) => ({ value: String(z), label: `${z} %` }));

  return (
    <section>
      <SectionHeader title={t.settings.sections.canvas} description={c.description} />
      <SettingRow label={c.liveTerminals} description={c.liveTerminalsHint}>
        <Stepper
          label={c.liveTerminals}
          value={settings.liveTerminals}
          min={TERMINAL_LIMITS.liveTerminals.min}
          max={TERMINAL_LIMITS.liveTerminals.max}
          onChange={(liveTerminals) => update({ liveTerminals })}
        />
      </SettingRow>
      <SettingRow label={c.minZoom} description={c.minZoomHint} htmlFor="settings-min-zoom">
        <SelectField
          id="settings-min-zoom"
          options={zooms}
          value={String(settings.liveMinZoom)}
          onChange={(value) => update({ liveMinZoom: Number(value) })}
          className="w-[120px]"
        />
      </SettingRow>
      <SettingRow label={c.snap} description={c.snapHint}>
        <Toggle
          checked={settings.canvasSnap}
          onChange={(canvasSnap) => update({ canvasSnap })}
          label={c.snap}
        />
      </SettingRow>
      <SettingRow label={c.minimap} description={c.minimapHint}>
        <Toggle
          checked={settings.minimap}
          onChange={(minimap) => update({ minimap })}
          label={c.minimap}
        />
      </SettingRow>
      <SettingRow label={c.usage} description={c.usageHint}>
        <Toggle
          checked={settings.showUsage}
          onChange={(showUsage) => update({ showUsage })}
          label={c.usage}
        />
      </SettingRow>
    </section>
  );
}
