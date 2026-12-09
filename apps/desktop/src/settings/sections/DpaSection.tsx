import { useState } from "react";
import { AutoIcon, EyeIcon, EyeOffIcon, LockIcon } from "@/components/ui/icons";
import { DpaHero } from "@/dpa/DpaHero";
import { errorText } from "@/dpa/dpa-model";
import { useT } from "@/i18n/i18n";
import { DPA_REFRESH_MINUTES, MAX_DPA_TOKEN } from "@/settings/persistence";
import { useDpaStore } from "@/stores/dpa-store";
import { useSettingsStore } from "@/stores/settings-store";
import { fieldClass, SelectField, SettingRow, Toggle } from "../SettingsControls";

/**
 * Integración DPA: el token bearer de BCM de cada analista y cómo se ven sus tickets en el
 * Tablero. Solo lectura: Lenz nunca escribe en BCM.
 */
export function DpaSection() {
  const t = useT();
  const d = t.settings.dpa;
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const { tickets, error, loading, updatedAt, refresh, reset } = useDpaStore();
  const [draft, setDraft] = useState(settings.dpaToken);
  const [show, setShow] = useState(false);
  const [tested, setTested] = useState(false);

  const saved = settings.dpaToken;
  const connected = !!saved && draft.trim() === saved && !!updatedAt && !error;

  const test = async () => {
    const token = draft.trim();
    if (!token) return;
    if (token !== saved) {
      reset();
      update({ dpaToken: token });
    }
    setTested(true);
    await refresh(token);
  };

  const remove = () => {
    setDraft("");
    setTested(false);
    reset();
    update({ dpaToken: "" });
  };

  const refreshOptions = DPA_REFRESH_MINUTES.map((m) => ({
    value: String(m),
    label: d.refreshOptions[String(m)] ?? String(m),
  }));

  return (
    <section>
      <DpaHero status={<StatusPill connected={connected} />} />

      <div className="mb-5 flex flex-col gap-3.5 rounded-xl border border-navy-800 bg-navy-900 p-5">
        <div>
          <h3 className="m-0 font-semibold text-[14px]">{d.connection}</h3>
          <p className="m-0 mt-0.5 text-body text-ice/60">{d.connectionHint}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="dpa-token" className="font-medium text-small text-ice/80">
            {d.token}
          </label>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[240px] flex-1">
              <input
                id="dpa-token"
                type={show ? "text" : "password"}
                value={draft}
                maxLength={MAX_DPA_TOKEN}
                autoComplete="off"
                spellCheck={false}
                placeholder={d.tokenPlaceholder}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setTested(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void test();
                }}
                className={`${fieldClass} w-full pr-10 font-mono`}
              />
              <button
                type="button"
                aria-label={show ? d.hideToken : d.showToken}
                title={show ? d.hideToken : d.showToken}
                onClick={() => setShow(!show)}
                className="absolute top-1/2 right-1 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-ice/60 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
              >
                {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
              </button>
            </div>
            <button
              type="button"
              disabled={!draft.trim() || loading}
              onClick={() => void test()}
              className="h-[34px] cursor-pointer rounded-lg bg-electric-600 px-3.5 font-medium text-body text-white transition-[background-color,transform] duration-150 hover:bg-electric-400 active:scale-[0.97] disabled:cursor-default disabled:opacity-50 motion-reduce:transition-none"
            >
              {loading ? d.testing : d.test}
            </button>
            {saved && (
              <button
                type="button"
                onClick={remove}
                className="h-[34px] cursor-pointer rounded-lg border border-navy-800 px-3 text-body text-ice/70 hover:border-ice/25 hover:text-ice"
              >
                {d.remove}
              </button>
            )}
          </div>
          {tested && !loading && (
            <p
              role="status"
              className={`m-0 text-small ${error ? "text-err" : connected ? "text-ok" : "text-ice/60"}`}
            >
              {error ? errorText(error, d.errors) : connected ? d.ok(tickets.length) : null}
            </p>
          )}
          <div className="mt-1 flex items-start gap-2 rounded-lg bg-ice/[0.04] px-3 py-2.5 text-small text-ice/70 leading-relaxed">
            <LockIcon className="mt-0.5 size-3.5 flex-none" />
            <span>
              <strong className="font-medium text-ice">{d.readOnlyTitle}</strong> {d.readOnly}
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-navy-800 bg-navy-900 px-5">
        <SettingRow label={d.onBoard} description={d.onBoardHint}>
          <Toggle
            checked={settings.dpaOnBoard}
            onChange={(dpaOnBoard) => update({ dpaOnBoard })}
            label={d.onBoard}
          />
        </SettingRow>
        <SettingRow label={d.refresh} description={d.refreshHint} htmlFor="dpa-refresh">
          <SelectField
            id="dpa-refresh"
            options={refreshOptions}
            value={String(settings.dpaRefresh)}
            onChange={(value) => update({ dpaRefresh: Number(value) })}
          />
        </SettingRow>
        <SettingRow label={d.columns} description={d.columnsHint}>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-electric-400/10 px-2.5 font-medium text-electric-400 text-small">
            <AutoIcon className="size-3.5" />
            {d.auto}
          </span>
        </SettingRow>
      </div>
    </section>
  );
}

function StatusPill({ connected }: { connected: boolean }) {
  const t = useT();
  const d = t.settings.dpa;
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium text-small ${connected ? "bg-ok/12 text-ok" : "bg-warn/12 text-warn"}`}
    >
      <span className={`size-1.5 rounded-full ${connected ? "bg-ok" : "bg-warn"}`} />
      {connected ? d.connected : d.notConnected}
    </span>
  );
}
