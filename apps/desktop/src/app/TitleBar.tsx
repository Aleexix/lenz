import { hasBackend } from "@/lib/ipc";

/**
 * Barra de título transparente que flota sobre el contenido: solo sirve para arrastrar
 * la ventana. En macOS los semáforos nativos quedan encima (tauri.macos.conf.json).
 * En Windows no hay botones de ventana: se cierra con Alt+F4. Sin fondo ni logo.
 */
export function TitleBar() {
  const desktop = hasBackend();
  if (!desktop) return null;

  return (
    <header data-tauri-drag-region className="absolute inset-x-0 top-0 z-20 h-11 select-none" />
  );
}
