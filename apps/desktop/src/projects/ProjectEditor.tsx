import { Dices } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { avatarOf, DotsGlyph, ProjectAvatar } from "./ProjectAvatar";
import { removeProject, updateProject } from "./project-actions";
import { ProjectSymbolIcon } from "./project-symbols";
import {
  ampollaBits,
  DOT_GRID,
  dotIndex,
  iconBits,
  PROJECT_COLORS,
  PROJECT_SYMBOLS,
  type Project,
  type ProjectIcon,
} from "./projects";

/** Variantes de Ampollas que se muestran a la vez. */
const VARIANTS = 6;

/** Las 25 celdas de la cuadrícula de Dibujar, fila por fila. */
const DOTS = Array.from({ length: DOT_GRID * DOT_GRID }, (_, i) => {
  const row = Math.floor(i / DOT_GRID);
  const col = i % DOT_GRID;
  return { id: `r${row}c${col}`, row, col };
});

type IconKind = ProjectIcon["kind"];
const KINDS: IconKind[] = ["ampollas", "dots", "symbol"];

const label =
  "mb-2 block font-medium font-mono text-[11px] text-ice/60 uppercase tracking-[0.06em]";

/**
 * Personalizar un proyecto (clic derecho en el rail): nombre, ícono (Ampollas, dibujado a mano o
 * un símbolo) y color. Los cambios se guardan al instante.
 */
export function ProjectEditor({
  project,
  top,
  onClose,
}: {
  project: Project;
  /** Altura (px) del proyecto en el rail, para abrir el panel a su lado. */
  top: number;
  onClose: () => void;
}) {
  const t = useT().projects;
  const ref = useRef<HTMLDivElement>(null);
  const { icon } = project;
  const [page, setPage] = useState(() =>
    icon.kind === "ampollas" ? Math.floor(icon.seed / VARIANTS) : 0,
  );

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const setIcon = (next: ProjectIcon) => updateProject(project.id, { icon: next });
  const setKind = (kind: IconKind) => {
    if (kind === icon.kind) return;
    if (kind === "ampollas") setIcon({ kind, seed: page * VARIANTS });
    // Dibujar empieza desde lo que se ve ahora.
    if (kind === "dots")
      setIcon({ kind, bits: [...(iconBits(project.id, icon) ?? ampollaBits(project.id, 0))] });
    if (kind === "symbol") setIcon({ kind, name: "code" });
  };
  const toggleDot = (row: number, col: number) => {
    const bits = [...(iconBits(project.id, icon) ?? ampollaBits(project.id, 0))];
    const i = dotIndex(row, col);
    bits[i] = !bits[i];
    setIcon({ kind: "dots", bits });
  };
  const rename = (value: string) => {
    const name = value.trim();
    if (name && name !== project.name) updateProject(project.id, { name });
  };
  const onNameKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };
  const custom = !(PROJECT_COLORS as readonly string[]).includes(project.color);
  const bits = iconBits(project.id, icon);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t.edit(project.name)}
      className="lenz-pop absolute left-[calc(100%+6px)] z-50 flex w-[312px] origin-top-left flex-col rounded-2xl border border-navy-800 bg-navy-900 p-3 shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
      style={{ top: Math.max(8, top - 8), ["--pc" as string]: project.color }}
    >
      <div className="flex items-center gap-3 pb-3">
        <ProjectAvatar {...avatarOf(project)} size={52} filled />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label className="sr-only" htmlFor="lenz-project-name">
            {t.name}
          </label>
          <input
            id="lenz-project-name"
            key={project.id}
            defaultValue={project.name}
            maxLength={60}
            onBlur={(e) => rename(e.currentTarget.value)}
            onKeyDown={onNameKey}
            className="h-8 rounded-md border border-navy-800 bg-navy-950 px-2 font-semibold text-[13px] text-ice outline-none focus:border-electric-400"
          />
          <span className="truncate font-mono text-[11px] text-ice/60" title={project.path}>
            {project.path}
          </span>
        </div>
      </div>

      <section className="border-navy-800 border-t py-3">
        <span className={label}>{t.icon}</span>
        <div className="flex rounded-lg bg-navy-950 p-[3px] shadow-[inset_0_0_0_1px_var(--color-navy-800)]">
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={icon.kind === kind}
              onClick={() => setKind(kind)}
              className={`h-6 flex-1 cursor-pointer rounded-md border-0 font-medium text-[12px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-electric-400 ${
                icon.kind === kind
                  ? "bg-navy-800 text-ice"
                  : "bg-transparent text-ice/60 hover:text-ice"
              }`}
            >
              {t.iconKinds[kind]}
            </button>
          ))}
        </div>

        {icon.kind === "ampollas" && (
          <div className="mt-3">
            <p className="m-0 mb-2 text-[12px] text-ice/60 leading-snug">{t.ampollasHelp}</p>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: VARIANTS }, (_, i) => page * VARIANTS + i).map((seed) => (
                <Choice
                  key={seed}
                  label={t.variant(seed + 1)}
                  selected={icon.seed === seed}
                  onClick={() => setIcon({ kind: "ampollas", seed })}
                >
                  <DotsGlyph bits={ampollaBits(project.id, seed)} size={26} />
                </Choice>
              ))}
              <Choice label={t.moreVariants} selected={false} onClick={() => setPage((p) => p + 1)}>
                <Dices aria-hidden="true" className="size-4" />
              </Choice>
            </div>
          </div>
        )}

        {icon.kind === "dots" && bits && (
          <div className="mt-3">
            <fieldset className="m-0 mx-auto grid w-fit min-w-0 grid-cols-5 gap-0.5 rounded-lg border-0 bg-navy-950 bg-[linear-gradient(var(--color-navy-800),var(--color-navy-800))] bg-center bg-no-repeat p-2 [background-size:1px_100%]">
              <legend className="sr-only">{t.iconKinds.dots}</legend>
              {DOTS.map(({ id: dotId, row, col }) => {
                const on = bits[dotIndex(row, col)] === true;
                return (
                  <button
                    key={dotId}
                    type="button"
                    aria-label={t.dot(row + 1, col + 1)}
                    aria-pressed={on}
                    onClick={() => toggleDot(row, col)}
                    className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-transparent hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-electric-400"
                  >
                    <span
                      className="size-[7px] rounded-full transition-[scale,background-color] duration-[120ms] ease-out motion-reduce:transition-none"
                      style={{
                        background: on ? project.color : "var(--color-navy-800)",
                        scale: on ? "2" : "1",
                      }}
                    />
                  </button>
                );
              })}
            </fieldset>
            <p className="m-0 mt-2 text-[12px] text-ice/60 leading-snug">{t.dotsHelp}</p>
          </div>
        )}

        {icon.kind === "symbol" && (
          <div className="mt-3 grid grid-cols-7 gap-1">
            {PROJECT_SYMBOLS.map((name) => (
              <Choice
                key={name}
                label={name}
                selected={icon.name === name}
                onClick={() => setIcon({ kind: "symbol", name })}
              >
                <ProjectSymbolIcon name={name} size={17} />
              </Choice>
            ))}
          </div>
        )}
      </section>

      <fieldset className="m-0 border-0 border-navy-800 border-t p-0 py-3">
        <legend className="sr-only">{t.color}</legend>
        <span className={label} aria-hidden="true">
          {t.color}
        </span>
        <div className="flex flex-wrap gap-2">
          {PROJECT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={project.color === color}
              onClick={() => updateProject(project.id, { color })}
              className="size-[22px] cursor-pointer rounded-full border-0 transition-[scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 active:scale-[0.92] motion-reduce:transition-none"
              style={{
                background: color,
                boxShadow:
                  project.color === color
                    ? `0 0 0 2px var(--color-navy-900), 0 0 0 4px ${color}`
                    : "none",
              }}
            />
          ))}
          <label
            title={t.customColor}
            className="relative size-[22px] cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(#ff7a7a,#ffd166,#7ee0a8,#6ea8ff,#c08cff,#ff7a7a)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-electric-400 has-[:focus-visible]:outline-offset-2"
            style={{
              boxShadow: custom
                ? `0 0 0 2px var(--color-navy-900), 0 0 0 4px ${project.color}`
                : "none",
            }}
          >
            <input
              type="color"
              aria-label={t.customColor}
              value={project.color}
              onChange={(e) => updateProject(project.id, { color: e.currentTarget.value })}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </fieldset>

      <div className="flex items-center gap-2 border-navy-800 border-t pt-3">
        <p className="m-0 flex-1 text-[11px] text-ice/60 leading-snug">{t.removeHint}</p>
        <button
          type="button"
          onClick={() => {
            onClose();
            removeProject(project.id);
          }}
          className="cursor-pointer rounded-md border border-err/40 bg-transparent px-2.5 py-1.5 text-[12px] text-err transition-[scale] duration-150 ease-out hover:bg-err/10 active:scale-[0.96] motion-reduce:transition-none"
        >
          {t.remove}
        </button>
      </div>
    </div>
  );
}

function Choice({
  label: name,
  selected,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={selected}
      onClick={onClick}
      className={`grid aspect-square cursor-pointer place-items-center rounded-lg border-0 transition-[scale,background-color] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] motion-reduce:transition-none ${
        selected ? "text-[var(--pc)]" : "bg-navy-950 text-ice/70 hover:bg-navy-800 hover:text-ice"
      }`}
      style={
        selected
          ? {
              background: "color-mix(in oklab, var(--pc) 18%, var(--color-navy-950))",
              boxShadow: "inset 0 0 0 1.5px var(--pc)",
            }
          : undefined
      }
    >
      {children}
    </button>
  );
}
