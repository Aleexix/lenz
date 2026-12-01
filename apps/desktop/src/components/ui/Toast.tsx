import { useEffect, useState } from "react";
import { useToastStore } from "@/stores/toast-store";

const VISIBLE_MS = 2200;

/** Aviso corto arriba y al centro de su contenedor (el lienzo, la vista Terminal, Notas). */
export function Toast() {
  const toast = useToastStore((s) => s.toast);
  const [visible, setVisible] = useState(false);

  // Cada vista (lienzo, Terminal, Notas) tiene su `<Toast>`. Al cambiar de vista se monta otro con el
  // último aviso guardado: solo se muestra lo que le quede de tiempo, y si ya pasó, nada.
  useEffect(() => {
    if (!toast) return;
    const left = VISIBLE_MS - (Date.now() - toast.at);
    if (left <= 0) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), left);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div
      role="status"
      className={`pointer-events-none absolute top-3.5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-electric-400/40 bg-navy-800 px-3 py-2 text-body whitespace-nowrap shadow-card transition-[opacity,translate] motion-reduce:transition-none ${visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"}`}
    >
      {toast?.text}
    </div>
  );
}
