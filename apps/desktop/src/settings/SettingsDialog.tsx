import { lazy, Suspense, useState } from "react";
import type { SettingsDialogProps } from "./SettingsDialogView";

/** Ajustes (todas sus secciones) va en su propio chunk: se descarga la primera vez que se abre. */
const load = () => import("./SettingsDialogView");
const SettingsDialogView = lazy(() => load().then((m) => ({ default: m.SettingsDialogView })));

/** Descarga Ajustes por adelantado (en un momento libre), para que se abra sin espera. */
export const preloadSettings = () => void load();

export function SettingsDialog(props: SettingsDialogProps) {
  // Hasta la primera vez que se abre no se monta nada; después queda montado para poder cerrarse.
  const [used, setUsed] = useState(props.open);
  if (props.open && !used) setUsed(true);
  if (!used) return null;
  return (
    <Suspense fallback={null}>
      <SettingsDialogView {...props} />
    </Suspense>
  );
}
