import { type ChangeEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import {
  BACKGROUND_ACCEPT,
  BACKGROUND_LIMITS,
  type BackgroundProblem,
  backgroundSharpness,
  screenPixels,
} from "@/canvas/background-image";
import { BACKGROUND_GROUPS, type BackgroundPreset, presetFile } from "@/canvas/background-presets";
import { CanvasBackdrop } from "@/canvas/CanvasBackdrop";
import { useT } from "@/i18n/i18n";
import { useCanvasBackgroundStore } from "@/stores/canvas-background-store";
import { useSettingsStore } from "@/stores/settings-store";
import { LIVE_ZOOMS, TERMINAL_LIMITS } from "../persistence";
import { SectionHeader, SelectField, SettingRow, Stepper, Toggle } from "../SettingsControls";

const buttonClass =
  "cursor-pointer rounded-lg border border-electric-400/30 bg-navy-900 px-3 py-1.5 text-body text-ice transition-colors hover:border-electric-400/60 disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-electric-400";

/** Lienzo: fondo, rendimiento (terminales en vivo) y ayudas visuales. Se aplica al instante. */
export function CanvasSection() {
  const t = useT();
  const c = t.settings.canvas;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const zooms = LIVE_ZOOMS.map((z) => ({ value: String(z), label: `${z} %` }));
  const background = useCanvasBackgroundStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<BackgroundProblem | "save" | null>(null);
  const [busy, setBusy] = useState(false);
  // El fondo incluido que se eligió en esta sesión (el daemon solo guarda la imagen).
  const [presetId, setPresetId] = useState<string | null>(null);

  const pickImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // Permite volver a elegir el mismo archivo.
    if (!file) return;
    setBusy(true);
    setProblem(await background.set(file));
    setPresetId(null);
    setBusy(false);
  };

  const pickPreset = async (preset: BackgroundPreset) => {
    setBusy(true);
    try {
      const result = await background.set(await presetFile(preset));
      setProblem(result);
      if (!result) setPresetId(preset.id);
    } catch {
      setProblem("save");
    }
    setBusy(false);
  };

  return (
    <section>
      <SectionHeader title={t.settings.sections.canvas} description={c.description} />

      <div className="border-electric-400/10 border-b pt-1 pb-4">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="font-medium text-sm">{c.background}</div>
          <div className="text-body text-ice/60">{c.backgroundHint}</div>
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <div className="relative aspect-video w-[240px] flex-none overflow-hidden rounded-lg border border-electric-400/20 bg-navy-950">
            {background.url ? (
              <CanvasBackdrop
                url={background.url}
                dim={settings.canvasDim}
                blur={settings.canvasBlur}
                compact
              />
            ) : (
              <div
                className="grid h-full place-items-center text-body text-ice/60"
                style={{
                  backgroundImage:
                    "radial-gradient(color-mix(in srgb, var(--color-electric-400) 35%, transparent) 1px, transparent 1px)",
                  backgroundSize: "10px 10px",
                }}
              >
                {c.noImage}
              </div>
            )}
          </div>
          <div className="flex min-w-[220px] flex-1 flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                {background.url ? c.changeImage : c.pickImage}
              </button>
              {background.url && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy}
                  onClick={() => {
                    setProblem(null);
                    setPresetId(null);
                    void background.clear();
                  }}
                >
                  {c.removeImage}
                </button>
              )}
            </div>
            <p className="m-0 text-body text-ice/60">{c.recommended}</p>
            {background.size && <SharpnessNote size={background.size} />}
            {problem && (
              <p role="alert" className="m-0 text-body text-err">
                {c.imageErrors[problem]}
              </p>
            )}
          </div>
        </div>
        {BACKGROUND_GROUPS.length > 0 && (
          <PresetPicker
            selected={background.url !== null ? presetId : null}
            busy={busy}
            onPick={(preset) => void pickPreset(preset)}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          accept={BACKGROUND_ACCEPT}
          className="hidden"
          onChange={pickImage}
        />
      </div>
      {background.url && (
        <>
          <SettingRow label={c.dim} description={c.dimHint}>
            <Stepper
              label={c.dim}
              value={settings.canvasDim}
              min={BACKGROUND_LIMITS.dim.min}
              max={BACKGROUND_LIMITS.dim.max}
              step={BACKGROUND_LIMITS.dim.step}
              format={(v) => `${v} %`}
              onChange={(canvasDim) => update({ canvasDim })}
            />
          </SettingRow>
          <SettingRow label={c.blur} description={c.blurHint}>
            <Stepper
              label={c.blur}
              value={settings.canvasBlur}
              min={BACKGROUND_LIMITS.blur.min}
              max={BACKGROUND_LIMITS.blur.max}
              step={BACKGROUND_LIMITS.blur.step}
              format={(v) => `${v} px`}
              onChange={(canvasBlur) => update({ canvasBlur })}
            />
          </SettingRow>
          <SettingRow label={c.dots} description={c.dotsHint}>
            <Toggle
              checked={settings.canvasDots}
              onChange={(canvasDots) => update({ canvasDots })}
              label={c.dots}
            />
          </SettingRow>
        </>
      )}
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

const SHARPNESS_TONE = { sharp: "text-ok", soft: "text-warn", blurry: "text-err" } as const;

/** Cuánto mide la imagen, cuánto mide la pantalla y qué tan nítida se verá. */
function SharpnessNote({ size }: { size: { width: number; height: number } }) {
  const c = useT().settings.canvas;
  const screen = screenPixels();
  const { stretch, level } = backgroundSharpness(size, screen);
  return (
    <div className="flex flex-col gap-1 text-body">
      <p className="m-0 text-ice/60">
        {c.imageSize(size.width, size.height)} · {c.screenSize(screen.width, screen.height)}
      </p>
      <p className={`m-0 ${SHARPNESS_TONE[level]}`}>{c.sharpness[level](stretch, screen.width)}</p>
    </div>
  );
}

/**
 * Los fondos incluidos, un grupo a la vez: pestañas arriba (con flechas para moverse entre ellas)
 * y solo las miniaturas del grupo elegido, cada una con su nombre. Abre en el grupo del fondo que
 * está puesto, o en el primero.
 */
function PresetPicker({
  selected,
  busy,
  onPick,
}: {
  selected: string | null;
  busy: boolean;
  onPick: (preset: BackgroundPreset) => void;
}) {
  const c = useT().settings.canvas;
  const tabsId = useId();
  const [groupId, setGroupId] = useState(
    () =>
      BACKGROUND_GROUPS.find((g) => g.presets.some((p) => p.id === selected))?.id ??
      BACKGROUND_GROUPS[0]?.id,
  );
  const group = BACKGROUND_GROUPS.find((g) => g.id === groupId) ?? BACKGROUND_GROUPS[0];
  if (!group) return null;

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = BACKGROUND_GROUPS.findIndex((g) => g.id === group.id);
    const n = BACKGROUND_GROUPS.length;
    const next = BACKGROUND_GROUPS[(i + (e.key === "ArrowRight" ? 1 : n - 1)) % n];
    if (!next) return;
    setGroupId(next.id);
    document.getElementById(`${tabsId}-${next.id}`)?.focus();
  };

  return (
    <div className="mt-4">
      <div className="mb-2 font-medium text-body text-ice/85">{c.presets}</div>
      <div
        role="tablist"
        aria-label={c.presets}
        onKeyDown={onTabKey}
        className="mb-3 flex flex-wrap gap-1"
      >
        {BACKGROUND_GROUPS.map((g) => {
          const on = g.id === group.id;
          return (
            <button
              key={g.id}
              id={`${tabsId}-${g.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`${tabsId}-panel`}
              tabIndex={on ? 0 : -1}
              onClick={() => setGroupId(g.id)}
              className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-small transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${on ? "border-navy-800 bg-navy-800 text-ice" : "border-transparent bg-transparent text-ice/60 hover:text-ice"}`}
            >
              {c.presetGroups[g.id]}
              <span className={on ? "text-ice/60" : "text-ice/40"}>{g.presets.length}</span>
            </button>
          );
        })}
      </div>
      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${group.id}`}
        className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-2 gap-y-3"
      >
        {group.presets.map((preset) => {
          const on = preset.id === selected;
          const name = c.presetNames[preset.id] ?? preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={on}
              title={name}
              disabled={busy}
              onClick={() => onPick(preset)}
              className="group/preset flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 disabled:cursor-progress"
            >
              <span
                className={`block aspect-video w-full overflow-hidden rounded-lg border bg-navy-950 transition-[border-color,box-shadow,scale] duration-150 ease-out group-active/preset:scale-[0.97] motion-reduce:transition-none ${on ? "border-electric-400 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-electric-400)_18%,transparent)]" : "border-electric-400/20 group-hover/preset:border-electric-400/60"}`}
              >
                <img
                  src={preset.thumb}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="block size-full object-cover"
                />
              </span>
              <span
                className={`truncate text-caption ${on ? "text-ice" : "text-ice/60 group-hover/preset:text-ice/85"}`}
              >
                {name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
