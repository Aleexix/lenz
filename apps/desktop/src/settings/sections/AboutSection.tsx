import { useEffect, useState } from "react";
import mark from "@/assets/brand/lenz-mark-white.svg";
import { Button } from "@/components/ui/Button";
import { getAppVersion, hasBackend } from "@/lib/ipc";
import { SettingRow, Toggle } from "../SettingsControls";

/** Acerca de: versión y actualizaciones. */
export function AboutSection() {
  const [version, setVersion] = useState<string | null>(null);
  const [autoUpdate, setAutoUpdate] = useState(true);

  useEffect(() => {
    if (!hasBackend()) return;
    getAppVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center gap-[18px] pt-2 pb-1">
        <img src={mark} alt="" className="w-16" />
        <div>
          <div className="font-semibold text-[40px] leading-none tracking-[-0.055em]">Lenz</div>
          <div className="mt-1.5 text-ice/70 text-sm">El sexto sentido de tu código.</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-electric-400/20 p-4">
        <div>
          <div className="font-mono text-[13px]">
            {version ? `v${version}` : "versión de desarrollo"}
          </div>
          <div className="mt-0.5 text-[12.5px] text-ice/60">Estás al día.</div>
        </div>
        <Button variant="ghost">Buscar actualizaciones</Button>
      </div>
      <SettingRow
        label="Actualizar automáticamente"
        description="Se instala al cerrar Lenz. Las terminales del daemon no se tocan."
      >
        <Toggle checked={autoUpdate} onChange={setAutoUpdate} label="Actualizar automáticamente" />
      </SettingRow>
    </section>
  );
}
