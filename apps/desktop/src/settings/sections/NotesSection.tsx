import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { GROUP_COLORS } from "@/notes/graph-colors";
import { renameZone, setZoneColor, setZoneCount, ZONE_COUNTS } from "@/notes/graph-zones";
import { useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { ZoneCount } from "../persistence";
import { fieldClass, SectionHeader, Segmented, SettingRow, Toggle } from "../SettingsControls";

/** Notas: la carpeta (bóveda) de la vista Notas y las zonas de su grafo. */
export function NotesSection() {
  const t = useT();
  const n = t.settings.notes;
  const vault = useSettingsStore((s) => s.settings.notesVault);
  const update = useSettingsStore((s) => s.update);
  const chooseVault = useNotesStore((s) => s.chooseVault);

  return (
    <section>
      <SectionHeader title={t.settings.sections.notes} description={n.description} />
      <SettingRow label={n.vault} description={n.vaultHint}>
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          <span
            className={`min-w-0 max-w-[360px] truncate font-mono text-caption ${vault ? "text-ice/85" : "text-ice/60"}`}
            title={vault ?? undefined}
          >
            {vault ?? n.none}
          </span>
          <Button variant="ghost" disabled={!hasBackend()} onClick={() => void chooseVault()}>
            {vault ? n.change : n.choose}
          </Button>
          {vault && (
            <Button
              variant="ghost"
              title={n.forgetHint}
              onClick={() => update({ notesVault: null, notesTabs: [], notesActive: null })}
            >
              {n.forget}
            </Button>
          )}
        </div>
      </SettingRow>
      <GraphZones />
    </section>
  );
}

/** Zonas del grafo: prenderlas, cuántas hay y el nombre y color de cada una. */
function GraphZones() {
  const t = useT();
  const n = t.settings.notes;
  const g = t.notes.graph;
  const layout = useSettingsStore((s) => s.settings.notesGraph);
  const update = useSettingsStore((s) => s.update);
  const vault = useSettingsStore((s) => s.settings.notesVault);

  return (
    <>
      <SettingRow label={n.zones} description={n.zonesHint}>
        <Toggle
          label={n.zones}
          checked={layout.zones}
          onChange={(zones) =>
            update({ notesGraph: { ...layout, zones, vault: layout.vault ?? vault } })
          }
        />
      </SettingRow>
      <SettingRow label={n.zoneCount} description={n.zoneCountHint}>
        <Segmented
          label={n.zoneCount}
          options={ZONE_COUNTS.map((c) => ({ value: String(c), label: String(c) }))}
          value={String(layout.count)}
          onChange={(v) => setZoneCount(Number(v) as ZoneCount)}
        />
      </SettingRow>
      <div className="border-navy-800 border-b py-4">
        <div className="mb-3">
          <div className="text-body text-ice">{n.zoneList}</div>
          <div className="mt-0.5 text-caption text-ice/60">{n.zoneListHint}</div>
        </div>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {Array.from({ length: layout.count }, (_, i) => {
            const color = layout.colors[i] ?? null;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: cada zona es su posición en la cuadrícula.
              <li key={i} className="flex flex-wrap items-center gap-3">
                <span
                  aria-hidden
                  className={`size-3 flex-none rounded-full ${color === null ? "border border-ice/40 border-dashed" : ""}`}
                  style={color === null ? undefined : { background: `var(${GROUP_COLORS[color]})` }}
                />
                <input
                  key={layout.names[i] ?? ""}
                  id={`zone-name-${i}`}
                  aria-label={g.zoneName(i + 1)}
                  placeholder={g.zone(i + 1)}
                  defaultValue={layout.names[i] ?? ""}
                  maxLength={40}
                  spellCheck={false}
                  onBlur={(e) => renameZone(i, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  className={`${fieldClass} w-52 min-w-0`}
                />
                <fieldset
                  aria-label={g.zoneColor(i + 1)}
                  className="m-0 flex min-w-0 flex-wrap gap-1 border-0 p-0"
                >
                  <ColorSwatch
                    label={g.zoneNoColor}
                    pressed={color === null}
                    onClick={() => setZoneColor(i, null)}
                  />
                  {GROUP_COLORS.map((token, c) => (
                    <ColorSwatch
                      key={token}
                      label={`${g.zoneColor(i + 1)} ${c + 1}`}
                      token={token}
                      pressed={color === c}
                      onClick={() => setZoneColor(i, c)}
                    />
                  ))}
                </fieldset>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function ColorSwatch({
  label,
  token,
  pressed,
  onClick,
}: {
  label: string;
  token?: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`grid size-7 cursor-pointer place-items-center rounded-md border bg-transparent p-0 hover:bg-ice/10 focus-visible:outline-2 focus-visible:outline-electric-400 ${
        pressed ? "border-ice/50" : "border-transparent"
      }`}
    >
      <span
        className={`size-3.5 rounded-full ${token ? "" : "border border-ice/40 border-dashed"}`}
        style={token ? { background: `var(${token})` } : undefined}
      />
    </button>
  );
}
