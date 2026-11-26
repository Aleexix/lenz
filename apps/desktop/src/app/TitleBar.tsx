import { hasBackend } from "@/lib/ipc";
import { WindowControls } from "./WindowControls";

/**
 * Barra de título transparente que flota sobre el contenido: solo sirve para arrastrar
 * la ventana. En macOS los semáforos nativos quedan encima (tauri.macos.conf.json).
 * En Windows van los botones de la ventana arriba a la derecha. Sin fondo ni logo.
 */
export function TitleBar() {
  const desktop = hasBackend();
  if (!desktop) return null;

  return (
    <header
      data-tauri-drag-region
      className="absolute inset-x-0 top-0 z-20 flex h-11 select-none justify-end"
    >
      <WindowControls />
    </header>
  );
}
