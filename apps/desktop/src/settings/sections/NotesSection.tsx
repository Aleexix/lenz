import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { useNotesStore } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import { SectionHeader, SettingRow } from "../SettingsControls";

/** Notas: la carpeta (bóveda) de la vista Notas. */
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
    </section>
  );
}
