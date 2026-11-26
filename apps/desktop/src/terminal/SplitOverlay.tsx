import type { ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { useT } from "@/i18n/i18n";
import { type DropZone, type Rect, type SplitPath, zoneRect } from "./pane-layout";

export const pct = (r: Rect) => ({
  left: `${r.x * 100}%`,
  top: `${r.y * 100}%`,
  width: `${r.w * 100}%`,
  height: `${r.h * 100}%`,
});

type Splitter = { path: SplitPath; dir: "row" | "col"; ratio: number; rect: Rect };

/**
 * Separadores entre paneles: se arrastran para cambiar el reparto. `onResize` recibe la
 * proporción nueva (0–1) dentro del rectángulo que divide ese separador.
 */
export function Splitters({
  splitters,
  area,
  onResize,
}: {
  splitters: Splitter[];
  area: () => DOMRect | undefined;
  onResize: (path: SplitPath, ratio: number) => void;
}) {
  const start = (e: ReactPointerEvent<HTMLDivElement>, s: Splitter) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add(s.dir === "row" ? "lenz-resizing-x" : "lenz-resizing-y");
    const move = (ev: PointerEvent) => {
      const box = area();
      if (!box) return;
      const ratio =
        s.dir === "row"
          ? ((ev.clientX - box.left) / box.width - s.rect.x) / s.rect.w
          : ((ev.clientY - box.top) / box.height - s.rect.y) / s.rect.h;
      onResize(s.path, ratio);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("lenz-resizing-x", "lenz-resizing-y");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };

  return (
    <>
      {splitters.map((s) => {
        const at =
          s.dir === "row"
            ? { x: s.rect.x + s.rect.w * s.ratio, y: s.rect.y, w: 0, h: s.rect.h }
            : { x: s.rect.x, y: s.rect.y + s.rect.h * s.ratio, w: s.rect.w, h: 0 };
        return (
          // biome-ignore lint/a11y/useSemanticElements: separador arrastrable, no una regla visual.
          <div
            key={s.path.join("") || "root"}
            role="separator"
            aria-orientation={s.dir === "row" ? "vertical" : "horizontal"}
            aria-valuenow={Math.round(s.ratio * 100)}
            tabIndex={-1}
            onPointerDown={(e) => start(e, s)}
            className={`group absolute z-20 flex items-center justify-center ${
              s.dir === "row"
                ? "-ml-[5px] w-[10px] cursor-col-resize"
                : "-mt-[5px] h-[10px] cursor-row-resize"
            }`}
            style={
              s.dir === "row"
                ? { left: `${at.x * 100}%`, top: `${at.y * 100}%`, height: `${at.h * 100}%` }
                : { left: `${at.x * 100}%`, top: `${at.y * 100}%`, width: `${at.w * 100}%` }
            }
          >
            {/* Siempre visible (como en Orca): se nota dónde termina cada panel. */}
            <span
              className={`bg-electric-400/25 transition-colors group-hover:bg-electric-400 motion-reduce:transition-none ${
                s.dir === "row" ? "h-full w-px group-hover:w-0.5" : "h-px w-full group-hover:h-0.5"
              }`}
            />
          </div>
        );
      })}
    </>
  );
}

/** `inset()` que deja ver solo `zone` dentro de `pane` (los dos en fracciones del área). */
function zoneClip(pane: Rect, zone: Rect): string {
  const pc = (v: number) => `${Math.max(0, v * 100).toFixed(2)}%`;
  const top = (zone.y - pane.y) / pane.h;
  const left = (zone.x - pane.x) / pane.w;
  const bottom = (pane.y + pane.h - (zone.y + zone.h)) / pane.h;
  const right = (pane.x + pane.w - (zone.x + zone.w)) / pane.w;
  return `inset(${pc(top)} ${pc(right)} ${pc(bottom)} ${pc(left)} round 8px)`;
}

/** Zona resaltada mientras se arrastra una pestaña, y la etiqueta que sigue al puntero. */
export function DropPreview({
  target,
  zone,
  reorder,
  icon,
  title,
  x,
  y,
}: {
  target: Rect | null;
  zone: DropZone | null;
  /** Está sobre una barra de pestañas (mover ahí). */
  reorder: boolean;
  /** Ícono de la pestaña (shell o agente). */
  icon: ReactNode;
  title: string;
  x: number;
  y: number;
}) {
  const t = useT().terminal.split;
  const label = reorder || zone === "center" ? t.moveHere : zone ? t.split : t.dropHint;
  return (
    <>
      {target && zone && (
        // La caja ocupa todo el panel y la zona se recorta con `clip-path` (va en el compositor):
        // al pasar de un borde a otro no se recalcula el layout en cada cuadro.
        <div className="pointer-events-none absolute z-30 p-1" style={pct(target)}>
          <div
            className="h-full w-full rounded-lg border-2 border-electric-400 bg-electric-400/10 transition-[clip-path] duration-100 ease-out motion-reduce:transition-none"
            style={{ clipPath: zoneClip(target, zoneRect(target, zone)) }}
          />
        </div>
      )}
      <div
        className="pointer-events-none fixed z-50 flex -rotate-2 items-center gap-2 rounded-md border border-electric-400/60 bg-navy-900/95 px-2 py-1 text-ice text-small shadow-electric-400/20 shadow-xl"
        style={{ left: x + 14, top: y + 14 }}
      >
        {icon}
        <span className="max-w-48 truncate">{title}</span>
        <span className="text-ice/60">· {label}</span>
      </div>
    </>
  );
}
