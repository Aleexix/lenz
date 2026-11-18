import type { PointerEvent as ReactPointerEvent } from "react";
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
            <span
              className={`rounded-full bg-navy-800 transition-colors group-hover:bg-electric-400 motion-reduce:transition-none ${
                s.dir === "row" ? "h-full w-px" : "h-px w-full"
              }`}
            />
          </div>
        );
      })}
    </>
  );
}

/** Zona resaltada mientras se arrastra una pestaña, y la etiqueta que sigue al puntero. */
export function DropPreview({
  target,
  zone,
  reorder,
  number,
  dot,
  title,
  x,
  y,
}: {
  target: Rect | null;
  zone: DropZone | null;
  /** Está sobre la barra de pestañas (reordenar). */
  reorder: boolean;
  number: number;
  /** Clase del color de la sesión. */
  dot: string;
  title: string;
  x: number;
  y: number;
}) {
  const t = useT().terminal.split;
  const label = reorder ? t.moveHere : zone === "center" ? t.replace : zone ? t.split : t.dropHint;
  return (
    <>
      {target && zone && (
        <div
          className="pointer-events-none absolute z-30 p-1 transition-all duration-100 motion-reduce:transition-none"
          style={pct(zoneRect(target, zone))}
        >
          <div className="h-full w-full rounded-lg border-2 border-electric-400 bg-electric-400/10 shadow-[0_0_24px] shadow-electric-400/20" />
        </div>
      )}
      <div
        className="pointer-events-none fixed z-50 flex -rotate-2 items-center gap-2 rounded-md border border-electric-400/60 bg-navy-900/95 px-2 py-1 font-mono text-ice text-xs shadow-electric-400/20 shadow-xl"
        style={{ left: x + 14, top: y + 14 }}
      >
        <span
          className={`flex h-4 min-w-4 items-center justify-center rounded px-0.5 font-semibold text-[10px] text-navy-975 ${dot}`}
        >
          {number}
        </span>
        <span className="max-w-48 truncate">{title}</span>
        <span className="text-ice/45">· {label}</span>
      </div>
    </>
  );
}
