import { useEffect, useState } from "react";

/** `true` si la ventana está visible y con foco. */
export const isWindowActive = () => document.visibilityState === "visible" && document.hasFocus();

/**
 * `true` mientras la ventana está visible y con foco. Sirve para pausar trabajo
 * que solo tiene sentido si el usuario está mirando (animaciones).
 * En Windows, la WebView2 no frena `requestAnimationFrame` al minimizar, así que
 * no basta con confiar en el navegador.
 */
export function useWindowActive(): boolean {
  const [active, setActive] = useState(isWindowActive);

  useEffect(() => {
    const update = () => setActive(isWindowActive());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return active;
}
