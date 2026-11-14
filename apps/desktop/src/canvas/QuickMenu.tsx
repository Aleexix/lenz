import { useEffect, useRef } from "react";
import { hasBackend } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { KindBadge } from "./nodes/NodeWindow";
import { KIND_LABEL } from "./relations";
import type { ContentKind } from "./types";

const OPTIONS: { kind: ContentKind; key: string; hint: string }[] = [
  { kind: "terminal", key: "T", hint: "Shell o agente en el daemon" },
  { kind: "task", key: "A", hint: "Con subtareas y avance" },
  { kind: "note", key: "N", hint: "Contexto, decisiones, reglas" },
];

const HEADINGS = {
  point: "Crear aquí",
  after: "Agregar y conectar",
  drop: "Crear y conectar",
  insert: "Insertar en la conexión",
} as const;

/** Menú rápido para elegir qué nodo crear (doble clic, "+", o conexión soltada en el vacío). */
export function QuickMenu() {
  const menu = useCanvasStore((s) => s.menu);
  const closeMenu = useCanvasStore((s) => s.closeMenu);
  const createAt = useCanvasStore((s) => s.createAt);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu();
        return;
      }
      const option = OPTIONS.find((o) => o.key.toLowerCase() === e.key.toLowerCase());
      if (!option) return;
      // El atajo lo resuelve el menú, no el lienzo.
      e.preventDefault();
      e.stopImmediatePropagation();
      createAt(option.kind, menu.place);
    };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [menu, closeMenu, createAt]);

  if (!menu) return null;
  // Que no se salga de la ventana.
  const left = Math.min(menu.clientX + 8, window.innerWidth - 240);
  const top = Math.min(menu.clientY + 8, window.innerHeight - 190);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-[15] flex min-w-[220px] flex-col gap-px rounded-[11px] border border-electric-400/40 bg-navy-900 p-[5px] shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
      style={{ left, top }}
    >
      <h5 className="mx-2 mt-[3px] mb-[5px] font-medium font-mono text-[10px] text-ice/40 uppercase tracking-[0.08em]">
        {HEADINGS[menu.place.kind]}
      </h5>
      {OPTIONS.map(({ kind, key, hint }) => {
        const disabled = kind === "terminal" && !hasBackend();
        return (
          <button
            key={kind}
            type="button"
            role="menuitem"
            disabled={disabled}
            className="flex cursor-pointer items-center gap-[9px] rounded-[7px] border-0 bg-transparent px-2 py-[7px] text-left text-[13px] hover:bg-navy-800 focus-visible:bg-navy-800 focus-visible:outline-none disabled:cursor-default disabled:opacity-40"
            onClick={() => createAt(kind, menu.place)}
          >
            <KindBadge kind={kind} />
            <span>
              {KIND_LABEL[kind]}
              <em className="block text-[11px] text-ice/50 not-italic">
                {disabled ? "Necesita la app de escritorio" : hint}
              </em>
            </span>
            <small className="ml-auto font-mono text-[10.5px] text-ice/40">{key}</small>
          </button>
        );
      })}
    </div>
  );
}
