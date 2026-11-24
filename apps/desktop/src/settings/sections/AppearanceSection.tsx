import { type ChangeEvent, useRef, useState } from "react";
import { CloseIcon, PlusIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useSettingsStore } from "@/stores/settings-store";
import {
  ACCENTS,
  accentColors,
  allThemes,
  DEFAULT_THEME,
  MAX_CUSTOM_THEMES,
  type Palette,
  type PaletteMode,
  paletteFor,
  parseTheme,
  type ThemeDef,
  type ThemeMode,
  themeModes,
} from "../appearance-options";
import { findTheme, resolveAppearance } from "../apply-appearance";
import { SectionHeader, SettingRow } from "../SettingsControls";

const MODES: ThemeMode[] = ["dark", "light", "system"];

const cardClass = (on: boolean) =>
  `flex w-full cursor-pointer flex-col gap-2 rounded-xl border bg-transparent p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "border-electric-400 text-ice shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-electric-400)_18%,transparent)]" : "border-electric-400/20 text-ice/80 hover:border-electric-400/50"}`;

type ImportStatus = { ok: boolean; text: string } | null;

/** Apariencia: temas, modo claro u oscuro y color de acento. Se aplica al instante. */
export function AppearanceSection() {
  const t = useT();
  const text = t.settings.appearance;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<ImportStatus>(null);

  const themes = allThemes(settings.customThemes);
  const current = findTheme(settings);
  const appearance = resolveAppearance(settings);
  const modes = themeModes(current);

  const pickTheme = (theme: ThemeDef) => {
    const only = themeModes(theme);
    update({
      theme: theme.id,
      accent: theme.accent,
      // Un tema de un solo modo se ve en ese modo.
      ...(only.length === 1 && only[0] ? { mode: only[0] } : {}),
    });
  };

  const removeTheme = (theme: ThemeDef) => {
    const customThemes = settings.customThemes.filter((x) => x.id !== theme.id);
    update(theme.id === settings.theme ? { customThemes, theme: DEFAULT_THEME } : { customThemes });
    setStatus(null);
  };

  const importTheme = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // Permite volver a elegir el mismo archivo.
    if (!file) return;
    if (settings.customThemes.length >= MAX_CUSTOM_THEMES) {
      setStatus({ ok: false, text: text.importFull(MAX_CUSTOM_THEMES) });
      return;
    }
    let theme: ThemeDef | null = null;
    try {
      theme = parseTheme(JSON.parse(await file.text()), `custom-${Date.now().toString(36)}`);
    } catch {
      theme = null;
    }
    if (!theme) {
      setStatus({ ok: false, text: text.importInvalid });
      return;
    }
    const { customThemes } = useSettingsStore.getState().settings;
    update({ customThemes: [...customThemes, theme] });
    pickTheme(theme);
    setStatus({ ok: true, text: text.imported(theme.name) });
  };

  return (
    <section>
      <SectionHeader title={t.settings.sections.appearance} description={text.description} />

      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <div className="font-medium text-sm">{text.themes}</div>
        <div className="text-[12.5px] text-ice/60">{text.themesHint}</div>
      </div>
      <fieldset
        aria-label={text.themes}
        className="m-0 grid min-w-0 grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 border-0 p-0"
      >
        {themes.map((theme) => {
          const on = theme.id === current.id;
          return (
            <div key={theme.id} className="group relative">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => pickTheme(theme)}
                className={cardClass(on)}
              >
                <ThemePreview
                  colors={paletteFor(theme, appearance.mode)}
                  accent={accentColors(theme.accent, appearance.mode).strong}
                />
                <span className="flex items-center justify-between gap-2 px-1 pb-0.5">
                  <span className="min-w-0 truncate text-[13px]">{theme.name}</span>
                  <span className="flex-none font-mono text-[10.5px] text-ice/55">
                    {themeModes(theme)
                      .map((m) => text.modeShort[m])
                      .join(" · ")}
                  </span>
                </span>
              </button>
              {theme.custom && (
                <button
                  type="button"
                  aria-label={text.removeTheme(theme.name)}
                  title={text.removeTheme(theme.name)}
                  onClick={() => removeTheme(theme)}
                  className="absolute top-3.5 right-3.5 grid size-6 place-items-center rounded-md border border-electric-400/30 bg-navy-900/90 text-ice/70 opacity-0 transition-opacity hover:text-ice focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-electric-400 group-hover:opacity-100"
                >
                  <CloseIcon className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-electric-400/30 border-dashed bg-transparent text-[13px] text-electric-400 transition-colors hover:border-electric-400/60 focus-visible:outline-2 focus-visible:outline-electric-400"
        >
          <PlusIcon className="size-5" />
          {text.importTheme}
          <span className="font-mono text-[10.5px] text-ice/55">.json</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void importTheme(e)}
        />
      </fieldset>
      <p
        role="status"
        className={`m-0 min-h-[18px] border-electric-400/10 border-b pt-2 pb-[18px] text-[12.5px] ${status?.ok === false ? "text-err" : "text-ice/60"}`}
      >
        {status?.text}
      </p>

      <div className="mt-[18px] mb-2.5 flex items-baseline justify-between gap-3">
        <div className="font-medium text-sm">{text.mode}</div>
        {modes.length === 1 && modes[0] && (
          <div className="text-[12.5px] text-ice/60">{text.onlyMode(text.modeShort[modes[0]])}</div>
        )}
      </div>
      <fieldset
        aria-label={text.mode}
        className="m-0 grid min-w-0 grid-cols-3 gap-3 border-0 border-electric-400/10 border-b p-0 pb-[18px]"
      >
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={m === settings.mode}
            onClick={() => update({ mode: m })}
            className={cardClass(m === settings.mode)}
          >
            <ModePreview mode={m} theme={current} accent={settings.accent} />
            <span className="px-1 pb-0.5 text-[13px]">{text.modes[m]}</span>
          </button>
        ))}
      </fieldset>

      <SettingRow label={text.accent} description={text.accentHint}>
        <fieldset aria-label={text.accent} className="m-0 flex min-w-0 gap-2.5 border-0 p-0">
          {ACCENTS.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={x.id === settings.accent}
              aria-label={text.accents[x.id]}
              title={text.accents[x.id]}
              onClick={() => update({ accent: x.id })}
              className={`size-[30px] cursor-pointer rounded-full border-2 bg-transparent p-[3px] focus-visible:outline-2 focus-visible:outline-electric-400 ${x.id === settings.accent ? "border-ice" : "border-transparent hover:border-ice/35"}`}
            >
              <span className="block size-full rounded-full" style={{ background: x.color }} />
            </button>
          ))}
        </fieldset>
      </SettingRow>
    </section>
  );
}

/** Miniatura de la app pintada con la paleta de un tema. */
function ThemePreview({ colors, accent }: { colors: Palette; accent: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-24 overflow-hidden rounded-lg border border-electric-400/20"
      style={{ background: colors.bg }}
    >
      <span
        className="flex w-[18px] flex-col items-center gap-[5px] pt-2"
        style={{ background: colors.rail }}
      >
        <span className="size-2 rounded-[3px]" style={{ background: accent }} />
        <span className="size-2 rounded-[3px]" style={{ background: colors.surface }} />
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-2.5">
        <span className="h-1.5 w-[55%] rounded-[3px]" style={{ background: colors.text }} />
        <span className="h-6 rounded-[5px]" style={{ background: colors.surface }} />
        <span className="mt-auto flex items-center gap-[5px]">
          <span className="h-3 w-2/5 rounded" style={{ background: accent }} />
          <span className="size-[7px] rounded-full bg-ok" />
          <span className="size-[7px] rounded-full bg-warn" />
        </span>
      </span>
    </span>
  );
}

type ModePreviewProps = { mode: ThemeMode; theme: ThemeDef; accent: string };

/** Miniatura de un modo con la paleta del tema elegido: oscuro, claro o mitad y mitad. */
function ModePreview({ mode, theme, accent }: ModePreviewProps) {
  if (mode !== "system") {
    return (
      <ThemePreview colors={paletteFor(theme, mode)} accent={accentColors(accent, mode).strong} />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-24 overflow-hidden rounded-lg border border-electric-400/20"
    >
      {(["dark", "light"] as PaletteMode[]).map((m) => {
        const p = paletteFor(theme, m);
        return (
          <span key={m} className="flex flex-1 flex-col gap-1.5 p-2.5" style={{ background: p.bg }}>
            <span className="h-1.5 w-[70%] rounded-[3px]" style={{ background: p.text }} />
            <span
              className="mt-auto h-3.5 w-3/5 rounded"
              style={{ background: accentColors(accent, m).strong }}
            />
          </span>
        );
      })}
    </span>
  );
}
