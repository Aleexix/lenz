import { useEffect } from "react";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import { useCommandsStore } from "@/stores/commands-store";
import { useSettingsStore } from "@/stores/settings-store";
import { availableShells, detectShells, platformShells, type ShellId } from "@/terminal/shells";
import { type CursorStyle, type MascotCorner, TERMINAL_LIMITS } from "../persistence";
import {
  SectionHeader,
  Segmented,
  SelectField,
  SettingRow,
  Stepper,
  Toggle,
} from "../SettingsControls";

/** Terminal: shell, fuente, cursor, historial y copiar al seleccionar. */
export function TerminalSection() {
  const t = useT();
  const s = t.settings.terminal;
  const settings = useSettingsStore((x) => x.settings);
  const update = useSettingsStore((x) => x.update);
  const paths = useCommandsStore((x) => x.paths);

  useEffect(() => {
    void detectShells();
  }, []);

  // Sin la app de escritorio no se puede saber qué hay instalado: se muestran todas.
  const installed = hasBackend() ? availableShells(paths) : platformShells();
  const ids: ShellId[] = installed.includes(settings.shell)
    ? installed
    : [...installed, settings.shell];
  const shells = ids.map((value) => ({
    value,
    label: s.shells[value],
    hint:
      value === "system"
        ? isMac
          ? s.systemHintMac
          : s.systemHintWin
        : installed.includes(value)
          ? undefined
          : s.notInstalled,
  }));
  const cursors = (["block", "bar", "underline"] as const).map((value) => ({
    value,
    label: s.cursors[value],
  }));

  return (
    <section>
      <SectionHeader title={t.settings.sections.terminal} description={s.description} />

      <TerminalPreview fontSize={settings.terminalFontSize} cursor={settings.cursorStyle} />

      <SettingRow label={s.shell} description={s.shellHint} htmlFor="settings-shell">
        <SelectField
          id="settings-shell"
          options={shells}
          value={settings.shell}
          onChange={(value) => update({ shell: value as ShellId })}
          className="w-[230px]"
        />
      </SettingRow>
      <SettingRow label={s.fontSize} description={s.fontSizeHint}>
        <Stepper
          label={s.fontSize}
          value={settings.terminalFontSize}
          min={TERMINAL_LIMITS.fontSize.min}
          max={TERMINAL_LIMITS.fontSize.max}
          format={(v) => `${v}px`}
          onChange={(terminalFontSize) => update({ terminalFontSize })}
        />
      </SettingRow>
      <SettingRow label={s.cursor}>
        <Segmented
          label={s.cursor}
          options={cursors}
          value={settings.cursorStyle}
          onChange={(cursorStyle) => update({ cursorStyle })}
        />
      </SettingRow>
      <SettingRow label={s.scrollback} description={s.scrollbackHint}>
        <Stepper
          label={s.scrollback}
          value={settings.scrollback}
          min={TERMINAL_LIMITS.scrollback.min}
          max={TERMINAL_LIMITS.scrollback.max}
          step={TERMINAL_LIMITS.scrollback.step}
          format={(v) => v.toLocaleString(t.locale)}
          onChange={(scrollback) => update({ scrollback })}
        />
      </SettingRow>
      <SettingRow label={s.copyOnSelect} description={s.copyOnSelectHint}>
        <Toggle
          checked={settings.copyOnSelect}
          onChange={(copyOnSelect) => update({ copyOnSelect })}
          label={s.copyOnSelect}
        />
      </SettingRow>
      <SettingRow label={s.mascot} description={s.mascotHint}>
        <Toggle
          checked={settings.mascot}
          onChange={(mascot) => update({ mascot })}
          label={s.mascot}
        />
      </SettingRow>
      {settings.mascot && (
        <SettingRow label={s.mascotCorner}>
          <Segmented<MascotCorner>
            label={s.mascotCorner}
            value={settings.mascotCorner}
            options={(["left", "right"] as const).map((value) => ({
              value,
              label: s.mascotCorners[value],
            }))}
            onChange={(mascotCorner) => update({ mascotCorner })}
          />
        </SettingRow>
      )}
    </section>
  );
}

const CURSOR_CLASS: Record<CursorStyle, string> = {
  block: "h-[1.15em] w-[0.6em] align-text-bottom",
  bar: "h-[1.15em] w-[2px] align-text-bottom",
  underline: "h-[2px] w-[0.6em] align-baseline",
};

/** Muestra de cómo se ve una terminal con la fuente y el cursor elegidos. */
function TerminalPreview({ fontSize, cursor }: { fontSize: number; cursor: CursorStyle }) {
  const s = useT().settings.terminal;
  return (
    <div
      aria-hidden="true"
      className="lenz-term mb-1 rounded-[10px] border border-electric-400/20 bg-navy-950 px-4 py-3.5 font-mono leading-[1.55]"
      style={{ fontSize }}
    >
      <div>
        <span className="text-ok">~/lenz</span> <span className="text-electric-400">main</span> $
        claude
      </div>
      <div className="text-ice/60">{s.previewReading}</div>
      <div>
        <span className="text-warn">?</span> {s.previewAsk}{" "}
        <span className="text-electric-400">src/canvas</span>?{" "}
        <span
          className={`inline-block bg-electric-400 motion-safe:animate-pulse ${CURSOR_CLASS[cursor]}`}
        />
      </div>
    </div>
  );
}
