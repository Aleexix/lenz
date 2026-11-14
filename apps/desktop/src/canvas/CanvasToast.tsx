import { useEffect, useState } from "react";
import { useCanvasStore } from "@/stores/canvas-store";

const VISIBLE_MS = 2200;

/** Aviso corto arriba del lienzo. */
export function CanvasToast() {
  const toast = useCanvasStore((s) => s.toast);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div
      role="status"
      className={`pointer-events-none absolute top-3.5 left-1/2 z-50 -translate-x-1/2 rounded-[9px] border border-electric-400/40 bg-navy-800 px-3 py-2 text-[12.5px] whitespace-nowrap shadow-[0_12px_30px_rgba(0,0,0,0.45)] transition-[opacity,translate] motion-reduce:transition-none ${visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"}`}
    >
      {toast?.text}
    </div>
  );
}
