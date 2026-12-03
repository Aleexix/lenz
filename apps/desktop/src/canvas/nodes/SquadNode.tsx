import {
  type ControlPosition,
  type NodeProps,
  NodeResizeControl,
  NodeToolbar,
  Position,
  ResizeControlVariant,
} from "@xyflow/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { SQUAD_COLORS, SQUAD_MIN_WIDTH } from "../layout";
import type { SquadNodeType } from "../types";

/**
 * Grupo (squad): solo identifica. Un marco de color con nombre que envuelve a sus nodos.
 * El marco queda quieto al mover los nodos de adentro y crece solo si alguno se sale; con la
 * esquina o cualquier borde se cambia de tamaño, sin quedar más chico que sus nodos.
 */

/** Esquinas (un arco sobre la curva del marco, girado a cada lado) y bordes para cambiar el tamaño. */
const CORNERS: { position: ControlPosition; rotate: number }[] = [
  { position: "top-left", rotate: 180 },
  { position: "top-right", rotate: -90 },
  { position: "bottom-left", rotate: 90 },
  { position: "bottom-right", rotate: 0 },
];
const SIDES: ControlPosition[] = ["top", "right", "bottom", "left"];
const RESIZE_LIMITS = { minWidth: SQUAD_MIN_WIDTH, minHeight: 120 };
export function SquadNode({ id, data, selected }: NodeProps<SquadNodeType>) {
  const t = useT();
  const patchData = useCanvasStore((s) => s.patchData);
  const toggleSquad = useCanvasStore((s) => s.toggleSquad);
  /** Dónde se apretó la barra plegada: si luego no se movió, fue un clic (abrir), no arrastrar. */
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  const [palette, setPalette] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  // La paleta se cierra al deseleccionar el grupo.
  useEffect(() => {
    if (!selected) setPalette(false);
  }, [selected]);

  // Recién creado: el cursor queda en el nombre para escribirlo.
  useEffect(() => {
    if (!data.editTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
    patchData(id, "squad", { editTitle: false });
  }, [data.editTitle, id, patchData]);

  /** Pone el cursor en el nombre con todo seleccionado, listo para escribir otro. */
  const rename = () => {
    titleRef.current?.focus();
    titleRef.current?.select();
  };

  // El marco no compite con sus nodos; la barra con el nombre, teñida, es lo que lo identifica.
  // Se marca más al pasar el mouse por la barra, al seleccionarlo o al soltar algo encima.
  const frame = data.drop
    ? "border-dashed border-(--gc) bg-[color-mix(in_srgb,var(--gc)_14%,transparent)]"
    : selected
      ? "border-(--gc) bg-[color-mix(in_srgb,var(--gc)_9%,transparent)] shadow-[0_0_0_4px_color-mix(in_srgb,var(--gc)_20%,transparent)]"
      : "border-[color-mix(in_srgb,var(--gc)_60%,transparent)] bg-[color-mix(in_srgb,var(--gc)_7%,transparent)] has-[.lenz-squad-head:hover]:border-[color-mix(in_srgb,var(--gc)_85%,transparent)]";

  const toolbar = (
    <SquadToolbar
      id={id}
      data={data}
      selected={selected}
      palette={palette}
      setPalette={setPalette}
      onRename={rename}
    />
  );

  // Plegado: solo una barra con el nombre y cuántos nodos tiene. Un clic lo abre.
  if (data.collapsed) {
    return (
      <>
        <button
          type="button"
          className={`squad-drag-handle lenz-squad-head flex h-full w-full min-w-0 cursor-pointer items-center gap-2 rounded-[22px] border-2 pr-3 pl-4 text-left transition-[border-color,background-color] duration-150 active:cursor-grabbing ${
            selected
              ? "border-(--gc) shadow-[0_0_0_4px_color-mix(in_srgb,var(--gc)_20%,transparent)]"
              : "border-[color-mix(in_srgb,var(--gc)_70%,transparent)] hover:border-(--gc)"
          } bg-[color-mix(in_srgb,var(--gc)_22%,var(--color-navy-900))] shadow-[0_6px_18px_rgb(0_0_0/30%)]`}
          style={{ "--gc": data.color } as CSSProperties}
          title={t.canvas.squad.expandHint}
          onPointerDown={(e) => {
            pressAt.current = { x: e.clientX, y: e.clientY };
          }}
          onClick={(e) => {
            const at = pressAt.current;
            pressAt.current = null;
            if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 4) return;
            toggleSquad(id);
          }}
        >
          <span className="size-2.5 flex-none rounded-full bg-(--gc)" />
          <span className="flex-1 whitespace-nowrap font-semibold text-[13px] text-ice">
            {data.title}
          </span>
          <span className="flex-none font-mono text-caption text-ice/60 tabular-nums">
            {t.canvas.squad.nodes(data.members.length)}
          </span>
          <Chevron open={false} />
        </button>
        {toolbar}
      </>
    );
  }

  return (
    <div
      className={`relative h-full w-full rounded-[22px] border-2 transition-[border-color,background-color,box-shadow] duration-150 ${frame}`}
      style={{ "--gc": data.color } as CSSProperties}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: con teclado se pliega con su flecha; el clic en la barra es un atajo del mouse. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: ídem, la flecha es el botón accesible. */}
      <div
        className="squad-drag-handle lenz-squad-head absolute inset-x-0 top-0 flex h-[46px] min-w-0 cursor-grab items-center gap-1.5 rounded-t-[20px] border-[color-mix(in_srgb,var(--gc)_35%,transparent)] border-b bg-[color-mix(in_srgb,var(--gc)_24%,var(--color-navy-900))] pr-2 pl-4 active:cursor-grabbing"
        title={t.canvas.squad.collapseHint}
        onPointerDown={(e) => {
          pressAt.current = { x: e.clientX, y: e.clientY };
        }}
        // Un clic en la barra (no en el nombre, el color ni la flecha) lo pliega; arrastrarla, no.
        onClick={(e) => {
          const at = pressAt.current;
          pressAt.current = null;
          if (e.target instanceof Element && e.target.closest(".nodrag")) return;
          if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 4) return;
          toggleSquad(id);
        }}
      >
        <button
          type="button"
          className="nodrag size-2.5 flex-none cursor-pointer rounded-full border-0 bg-(--gc) p-0 transition-[scale] hover:scale-125"
          aria-label={t.canvas.squad.changeColor}
          title={t.canvas.squad.changeColor}
          // El clic también selecciona el grupo: la paleta se abre en su barra.
          onClick={() => setPalette(true)}
        />
        <input
          ref={titleRef}
          // Se ve editable: fondo al pasar el mouse y marco mientras se escribe.
          className="nodrag min-w-4 cursor-text rounded-md border-0 bg-transparent px-1.5 py-0.5 font-semibold text-[13px] text-ice/90 tracking-[-0.01em] outline-none hover:text-ice focus:text-ice transition-colors hover:bg-[color-mix(in_srgb,var(--gc)_12%,transparent)] focus:bg-navy-900 focus:shadow-[0_0_0_1.5px_var(--gc)]"
          value={data.title}
          title={t.canvas.squad.rename}
          size={Math.max(4, data.title.length + 1)}
          aria-label={t.canvas.squad.nameLabel}
          spellCheck={false}
          onChange={(e) => patchData(id, "squad", { title: e.target.value })}
          onDoubleClick={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
          // Sin nombre no se identifica: vacío vuelve al nombre por defecto.
          onBlur={(e) => {
            if (!e.currentTarget.value.trim()) {
              patchData(id, "squad", { title: t.canvas.squad.defaultTitle });
            }
          }}
        />
        <button
          type="button"
          className="nodrag ml-auto grid size-7 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-ice/60 transition-colors hover:bg-[color-mix(in_srgb,var(--gc)_16%,transparent)] hover:text-ice"
          aria-label={t.canvas.squad.collapse}
          title={t.canvas.squad.collapse}
          onClick={() => toggleSquad(id)}
        >
          <Chevron open />
        </button>
      </div>

      {data.members.length === 0 && (
        <div className="absolute inset-x-5 top-[58px] bottom-5 grid place-items-center rounded-xl border border-[color-mix(in_srgb,var(--gc)_25%,transparent)] border-dashed p-2.5 text-center text-ice/60 text-xs">
          {t.canvas.squad.empty}
        </div>
      )}

      {SIDES.map((side) => (
        <NodeResizeControl
          key={side}
          position={side}
          variant={ResizeControlVariant.Line}
          className="lenz-squad-edge"
          {...RESIZE_LIMITS}
        />
      ))}
      {CORNERS.map(({ position, rotate }) => (
        <NodeResizeControl
          key={position}
          position={position}
          className="lenz-squad-resize"
          style={{ background: "transparent", border: "none" }}
          {...RESIZE_LIMITS}
        >
          <svg
            viewBox="0 0 24 24"
            className="lenz-squad-grip size-full overflow-visible"
            style={{ rotate: `${rotate}deg` }}
          >
            <title>{t.canvas.squad.resize}</title>
            {/* Esquina en (12,12); el arco va sobre la curva del marco (radio 18.75: centrado en el
            borde, centro en -6,-6), de 15° a 75°. */}
            <path d="M12.11 -1.15 A18.75 18.75 0 0 1 -1.15 12.11" />
          </svg>
        </NodeResizeControl>
      ))}

      {toolbar}
    </div>
  );
}

type ToolbarProps = {
  id: string;
  data: SquadNodeType["data"];
  selected: boolean;
  palette: boolean;
  setPalette: (open: boolean) => void;
  onRename: () => void;
};

/** Barra del grupo seleccionado: color, plegar o abrir, renombrar y desagrupar. */
function SquadToolbar({ id, data, selected, palette, setPalette, onRename }: ToolbarProps) {
  const t = useT();
  const patchData = useCanvasStore((s) => s.patchData);
  const ungroup = useCanvasStore((s) => s.ungroup);
  const toggleSquad = useCanvasStore((s) => s.toggleSquad);
  return (
    <>
      {/* Sin zIndex propio la barra hereda el del grupo (-1 + 1 = 0) y queda bajo el panel del
          lienzo: el clic lo recibe el panel, que deselecciona el grupo, y el botón no responde. */}
      <NodeToolbar isVisible={selected} position={Position.Top} style={{ zIndex: 1000 }}>
        <div className="flex items-center gap-[3px] rounded-lg border border-electric-400/30 bg-navy-900/95 p-1 shadow-pop">
          <span className="max-w-60 truncate px-2 text-ice/60 text-xs">{data.title}</span>
          {palette ? (
            <fieldset
              className="m-0 flex items-center gap-1 border-0 px-1"
              aria-label={t.canvas.squad.changeColor}
            >
              {SQUAD_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={t.canvas.squad.color(color)}
                  aria-pressed={color === data.color}
                  className={`size-5 cursor-pointer rounded-full border-2 p-0 transition-transform hover:scale-110 ${color === data.color ? "border-ice" : "border-transparent"}`}
                  style={{ background: color }}
                  onClick={() => {
                    patchData(id, "squad", { color });
                    setPalette(false);
                  }}
                />
              ))}
              {/* Cualquier otro color, con el selector del sistema. */}
              <label
                className="relative grid size-5 cursor-pointer place-items-center rounded-full border-2 border-transparent bg-[conic-gradient(#ff8fa3,#f5b94a,#4fd1a1,#7fe0f0,#5b9bff,#c792ff,#ff8fa3)] hover:scale-110"
                title={t.canvas.squad.customColor}
              >
                <input
                  type="color"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  aria-label={t.canvas.squad.customColor}
                  value={data.color}
                  onChange={(e) => patchData(id, "squad", { color: e.target.value })}
                />
              </label>
            </fieldset>
          ) : (
            <button
              type="button"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-[5px] text-xs hover:bg-navy-800"
              onClick={() => setPalette(true)}
            >
              {/* La barra se dibuja fuera del grupo: no hereda `--gc`. */}
              <span className="size-2.5 rounded-full" style={{ background: data.color }} />
              {t.canvas.squad.colorAction}
            </button>
          )}
          <button
            type="button"
            className="cursor-pointer rounded-lg px-2.5 py-[5px] text-xs hover:bg-navy-800"
            onClick={() => toggleSquad(id)}
          >
            {data.collapsed ? t.canvas.squad.expand : t.canvas.squad.collapse}
          </button>
          {!data.collapsed && (
            <button
              type="button"
              className="cursor-pointer rounded-lg px-2.5 py-[5px] text-xs hover:bg-navy-800"
              onClick={onRename}
            >
              {t.canvas.squad.renameAction}
            </button>
          )}
          <button
            type="button"
            className="cursor-pointer rounded-lg px-2.5 py-[5px] text-xs hover:bg-navy-800"
            onClick={() => ungroup(id)}
          >
            {t.canvas.squad.ungroup}
          </button>
        </div>
      </NodeToolbar>
    </>
  );
}

/** Flecha de plegar (hacia arriba) o de abrir (hacia abajo). */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`size-3.5 flex-none text-current ${open ? "" : "rotate-180"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 10l4-4 4 4" />
    </svg>
  );
}
