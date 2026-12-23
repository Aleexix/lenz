import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Cuánto hay que dejar el mouse encima antes de mostrarlo. */
const SHOW_MS = 450;
/** Si ya se estaba mostrando uno, el siguiente sale enseguida (se recorre una barra rápido). */
const WARM_MS = 600;
/** Separación del elemento y del borde de la ventana, en px. */
const GAP = 6;

type Tip = { text: string; rect: DOMRect };

/**
 * Los `title` de toda la app como avisos con el estilo de Lenz, en lugar del tooltip nativo del
 * sistema: al pasar el mouse por un elemento con `title`, el texto pasa a `data-lenz-tip` (así
 * el sistema no muestra el suyo) y se dibuja aquí. Va una sola vez, en `App`.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    let current: HTMLElement | null = null;
    let lastHidden = 0;
    const hide = () => {
      window.clearTimeout(timer);
      if (current) lastHidden = Date.now();
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[title], [data-lenz-tip]");
      if (el === current) return;
      hide();
      if (!el) return;
      const title = el.getAttribute("title");
      if (title !== null) {
        // Sin `title` el sistema no muestra el suyo; el nombre accesible no se pierde.
        el.removeAttribute("title");
        if (title) el.dataset.lenzTip = title;
        if (title && !el.getAttribute("aria-label") && !el.textContent?.trim()) {
          el.setAttribute("aria-label", title);
        }
      }
      const text = el.dataset.lenzTip;
      if (!text) return;
      current = el;
      const warm = Date.now() - lastHidden < WARM_MS;
      timer = window.setTimeout(
        () => {
          if (current === el && el.isConnected) {
            setTip({ text, rect: el.getBoundingClientRect() });
          }
        },
        warm ? 0 : SHOW_MS,
      );
    };
    window.addEventListener("pointerover", over, true);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("wheel", hide, true);
    window.addEventListener("keydown", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerover", over, true);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("wheel", hide, true);
      window.removeEventListener("keydown", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Debajo del elemento si cabe (si no, arriba), centrado y sin salirse de la ventana.
  useEffect(() => {
    const box = boxRef.current;
    if (!tip || !box) {
      setPlace(null);
      return;
    }
    const { width, height } = box.getBoundingClientRect();
    const { rect } = tip;
    const below = rect.bottom + GAP + height <= window.innerHeight;
    const top = below ? rect.bottom + GAP : rect.top - GAP - height;
    const left = Math.min(
      Math.max(GAP, rect.left + rect.width / 2 - width / 2),
      window.innerWidth - width - GAP,
    );
    setPlace({ left, top });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      style={place ? { left: place.left, top: place.top } : { left: -9999, top: -9999 }}
      className="lenz-tip pointer-events-none fixed z-[1000] max-w-[320px] whitespace-pre-line rounded-md border border-navy-800 bg-navy-900 px-2 py-1 text-[11.5px] text-ice/90 leading-snug shadow-[0_6px_20px_-6px_rgba(0,0,0,0.6)]"
    >
      {tip.text}
    </div>,
    document.body,
  );
}
