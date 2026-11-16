import { useState } from "react";
import { SectionHeader, Segmented, SelectField, SettingRow, Toggle } from "../SettingsControls";

const LANGUAGES = [
  { value: "es", label: "Español" },
  { value: "en", label: "English" },
] as const;

const START_VIEWS = [
  { value: "terminal", label: "Terminal" },
  { value: "canvas", label: "Lienzo" },
  { value: "last", label: "La última" },
] as const;

type StartView = (typeof START_VIEWS)[number]["value"];

/** General: idioma, vista al entrar y avisos. */
export function GeneralSection() {
  const [language, setLanguage] = useState("es");
  const [startView, setStartView] = useState<StartView>("terminal");
  const [notify, setNotify] = useState(true);
  const [sound, setSound] = useState(false);

  return (
    <section>
      <SectionHeader title="General" description="Cómo arranca Lenz y cómo te avisa." />
      <SettingRow label="Idioma" description="Textos de la interfaz." htmlFor="settings-language">
        <SelectField
          id="settings-language"
          options={LANGUAGES}
          value={language}
          onChange={setLanguage}
        />
      </SettingRow>
      <SettingRow label="Vista al entrar" description="La primera vista del espacio de trabajo.">
        <Segmented
          label="Vista al entrar"
          options={START_VIEWS}
          value={startView}
          onChange={setStartView}
        />
      </SettingRow>
      <SettingRow
        label="Avisar cuando un agente pide atención"
        description="Notificación del sistema si la ventana no está al frente."
      >
        <Toggle
          checked={notify}
          onChange={setNotify}
          label="Avisar cuando un agente pide atención"
        />
      </SettingRow>
      <SettingRow
        label="Sonido al terminar una tarea"
        description="Un tono corto cuando un agente queda listo."
      >
        <Toggle checked={sound} onChange={setSound} label="Sonido al terminar una tarea" />
      </SettingRow>
    </section>
  );
}
