import { useState } from "react";
import { ensureNotifyPermission, playChime } from "@/agents/alerts";
import { LANGUAGES, useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import type { Language } from "@/settings/persistence";
import { useSettingsStore } from "@/stores/settings-store";
import { SectionHeader, Segmented, SelectField, SettingRow, Toggle } from "../SettingsControls";

/** General: idioma, vista al entrar y avisos. */
export function GeneralSection() {
  const t = useT();
  const g = t.settings.general;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const [notifyDenied, setNotifyDenied] = useState(false);

  // Si el sistema niega el permiso, el interruptor vuelve a apagarse y se explica por qué.
  const setNotify = (notify: boolean) => {
    setNotifyDenied(false);
    update({ notify });
    if (!notify) return;
    void ensureNotifyPermission().then((granted) => {
      if (granted || !hasBackend()) return;
      update({ notify: false });
      setNotifyDenied(true);
    });
  };

  const startViews = (["terminal", "canvas", "notes", "board", "last"] as const).map((value) => ({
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
      <SettingRow label={g.notify} description={notifyDenied ? undefined : g.notifyHint}>
        <Toggle checked={settings.notify} onChange={setNotify} label={g.notify} />
        {notifyDenied && (
          <p role="alert" className="m-0 w-full text-body text-err">
            {g.notifyDenied}
          </p>
        )}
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
