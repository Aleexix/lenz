import { ensureNotifyPermission, playChime } from "@/agents/alerts";
import { LANGUAGES, useT } from "@/i18n/i18n";
import type { Language } from "@/settings/persistence";
import { useSettingsStore } from "@/stores/settings-store";
import { SectionHeader, Segmented, SelectField, SettingRow, Toggle } from "../SettingsControls";

/** General: idioma, vista al entrar y avisos. */
export function GeneralSection() {
  const t = useT();
  const g = t.settings.general;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);

  const startViews = (["terminal", "canvas", "last"] as const).map((value) => ({
    value,
    label: g.startViews[value],
  }));

  return (
    <section>
      <SectionHeader title={t.settings.sections.general} description={g.description} />
      <SettingRow label={g.language} description={g.languageHint} htmlFor="settings-language">
        <SelectField
          id="settings-language"
          options={LANGUAGES}
          value={settings.language}
          onChange={(value) => update({ language: value as Language })}
        />
      </SettingRow>
      <SettingRow label={g.startView} description={g.startViewHint}>
        <Segmented
          label={g.startView}
          options={startViews}
          value={settings.startView}
          onChange={(startView) => update({ startView })}
        />
      </SettingRow>
      <SettingRow label={g.notify} description={g.notifyHint}>
        <Toggle
          checked={settings.notify}
          onChange={(notify) => {
            update({ notify });
            if (notify) void ensureNotifyPermission();
          }}
          label={g.notify}
        />
      </SettingRow>
      <SettingRow label={g.sound} description={g.soundHint}>
        <Toggle
          checked={settings.sound}
          onChange={(sound) => {
            update({ sound });
            // Al encenderlo suena una vez, para saber cómo es.
            if (sound) playChime();
          }}
          label={g.sound}
        />
      </SettingRow>
    </section>
  );
}
