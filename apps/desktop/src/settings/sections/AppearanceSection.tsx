import { useState } from "react";
import { PlusIcon } from "@/components/ui/icons";
import {
  ACCENTS,
  type AccentId,
  THEMES,
  type ThemeId,
  type ThemeMode,
} from "../appearance-options";
import { SectionHeader, SettingRow } from "../SettingsControls";

const MODES: { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "Oscuro" },
  { value: "light", label: "Claro" },
  { value: "system", label: "Según el sistema" },
];

const cardClass = (on: boolean) =>
  `flex cursor-pointer flex-col gap-2 rounded-xl border bg-transparent p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "border-electric-400 text-white shadow-[0_0_0_3px_rgba(91,155,255,0.18)]" : "border-electric-400/20 text-ice/80 hover:border-electric-400/50"}`;

/** Apariencia: temas, modo claro u oscuro y color de acento. */
export function AppearanceSection() {
  const [themeId, setThemeId] = useState<ThemeId>("lenz");
  const [mode, setMode] = useState<ThemeMode>("dark");
  const [accentId, setAccentId] = useState<AccentId>("electric");
  const accent = ACCENTS.find((a) => a.id === accentId)?.color ?? ACCENTS[0].color;

  const pickTheme = (id: ThemeId) => {
    const theme = THEMES.find((t) => t.id === id);
    if (!theme) return;
    setThemeId(id);
    setAccentId(theme.accent);
    setMode(theme.mode);
  };

  return (
    <section>
      <SectionHeader
        title="Apariencia"
        description="Temas, modo claro u oscuro y color de acento."
      />

      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <div className="font-medium text-sm">Temas</div>
        <div className="text-[12.5px] text-ice/60">Cada tema trae su paleta y su acento.</div>
      </div>
      <fieldset
        aria-label="Temas"
        className="m-0 min-w-0 border-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 border-electric-400/10 border-b pb-[18px]"
      >
        {THEMES.map((t) => {
          const on = t.id === themeId;
          const themeAccent = ACCENTS.find((a) => a.id === t.accent)?.color;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => pickTheme(t.id)}
              className={cardClass(on)}
            >
              <ThemePreview colors={t.colors} accent={themeAccent ?? accent} />
              <span className="flex items-center justify-between gap-2 px-1 pb-0.5">
                <span className="text-[13px]">{t.name}</span>
                <span className="font-mono text-[10.5px] text-ice/55">
                  {t.mode === "dark" ? "oscuro" : "claro"}
                </span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className="flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-electric-400/30 border-dashed bg-transparent text-[13px] text-electric-400 transition-colors hover:border-electric-400/60 focus-visible:outline-2 focus-visible:outline-electric-400"
        >
          <PlusIcon className="size-5" />
          Importar tema
          <span className="font-mono text-[10.5px] text-ice/55">.json</span>
        </button>
      </fieldset>

      <div className="mt-[18px] mb-2.5 font-medium text-sm">Modo</div>
      <fieldset
        aria-label="Modo"
        className="m-0 min-w-0 border-0 p-0 grid grid-cols-3 gap-3 border-electric-400/10 border-b pb-[18px]"
      >
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            aria-pressed={m.value === mode}
            onClick={() => setMode(m.value)}
            className={cardClass(m.value === mode)}
          >
            <ModePreview mode={m.value} accent={accent} />
            <span className="px-1 pb-0.5 text-[13px]">{m.label}</span>
          </button>
        ))}
      </fieldset>

      <SettingRow label="Color de acento" description="Botones, selección e interruptores.">
        <fieldset aria-label="Color de acento" className="m-0 min-w-0 border-0 p-0 flex gap-2.5">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === accentId}
              aria-label={a.label}
              title={a.label}
              onClick={() => setAccentId(a.id)}
              className={`size-[30px] cursor-pointer rounded-full border-2 bg-transparent p-[3px] focus-visible:outline-2 focus-visible:outline-electric-400 ${a.id === accentId ? "border-ice" : "border-transparent hover:border-ice/35"}`}
            >
              <span className="block size-full rounded-full" style={{ background: a.color }} />
            </button>
          ))}
        </fieldset>
      </SettingRow>
    </section>
  );
}

type Palette = { bg: string; rail: string; surface: string; text: string };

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

const DARK: Palette = { bg: "#070e2b", rail: "#050b22", surface: "#0d1a45", text: "#eef3fd" };
const LIGHT: Palette = { bg: "#eef3fd", rail: "#dde6f8", surface: "#ffffff", text: "#070e2b" };

/** Miniatura de un modo: oscuro, claro o mitad y mitad. */
function ModePreview({ mode, accent }: { mode: ThemeMode; accent: string }) {
  if (mode !== "system") {
    return <ThemePreview colors={mode === "dark" ? DARK : LIGHT} accent={accent} />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-24 overflow-hidden rounded-lg border border-electric-400/20"
    >
      {[DARK, LIGHT].map((p) => (
        <span
          key={p.bg}
          className="flex flex-1 flex-col gap-1.5 p-2.5"
          style={{ background: p.bg }}
        >
          <span className="h-1.5 w-[70%] rounded-[3px]" style={{ background: p.text }} />
          <span className="mt-auto h-3.5 w-3/5 rounded" style={{ background: accent }} />
        </span>
      ))}
    </span>
  );
}
