import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useT } from "@/i18n/i18n";
import { avatarOf, ProjectAvatar } from "./ProjectAvatar";
import { removeProject, updateProject } from "./project-actions";
import {
  PROJECT_COLORS,
  PROJECT_SYMBOLS,
  type Project,
  type ProjectIcon,
  type ProjectSymbol,
} from "./projects";

const sameIcon = (a: ProjectIcon, b: ProjectIcon) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Editar un proyecto (clic derecho en el rail): nombre, color e ícono (iniciales o un símbolo). Los
 * cambios se guardan al instante.
 */
export function ProjectEditor({
  project,
  top,
  onClose,
}: {
  project: Project;
  /** Altura (px) del ícono en el rail, para abrir el panel a su lado. */
  top: number;
  onClose: () => void;
}) {
  const t = useT().projects;
  const ref = useRef<HTMLDivElement>(null);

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

  const setIcon = (icon: ProjectIcon) => updateProject(project.id, { icon });
  const rename = (value: string) => {
    const name = value.trim();
    if (name && name !== project.name) updateProject(project.id, { name });
  };
  const onNameKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t.edit(project.name)}
      className="absolute left-[calc(100%+8px)] z-50 flex w-[300px] flex-col gap-4 rounded-xl border border-electric-400/30 bg-navy-900 p-4 shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
      style={{ top: Math.max(8, top - 12) }}
    >
      <div className="flex items-center gap-3">
        <ProjectAvatar {...avatarOf(project)} size={44} filled />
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
            className="h-8 rounded-md border border-navy-800 bg-navy-950 px-2 font-semibold text-[13.5px] text-ice outline-none focus:border-electric-400"
          />
          <span className="truncate font-mono text-[10.5px] text-ice/55" title={project.path}>
            {project.path}
          </span>
        </div>
      </div>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 font-mono text-[10.5px] text-ice/60 uppercase tracking-[0.08em]">
          {t.color}
        </legend>
        <div className="flex flex-wrap gap-2">
          {PROJECT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={project.color === color}
              onClick={() => updateProject(project.id, { color })}
              className="size-6 cursor-pointer rounded-full border-0 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2"
              style={{
                background: color,
                boxShadow:
                  project.color === color
                    ? `0 0 0 2px var(--color-navy-900), 0 0 0 4px ${color}`
                    : "none",
              }}
            />
          ))}
        </div>
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 font-mono text-[10.5px] text-ice/60 uppercase tracking-[0.08em]">
          {t.icon}
        </legend>
        <div className="grid grid-cols-7 gap-1.5">
          <IconChoice
            label={t.initials}
            selected={project.icon.kind === "initials"}
            onClick={() => setIcon({ kind: "initials" })}
          >
            <span className="font-bold text-[11px]">Aa</span>
          </IconChoice>
          {(Object.keys(PROJECT_SYMBOLS) as ProjectSymbol[]).map((name) => (
            <IconChoice
              key={name}
              label={name}
              selected={sameIcon(project.icon, { kind: "symbol", name })}
              onClick={() => setIcon({ kind: "symbol", name })}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={PROJECT_SYMBOLS[name]} />
              </svg>
            </IconChoice>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center gap-2 border-navy-800 border-t pt-3">
        <p className="m-0 flex-1 text-[11px] text-ice/55 leading-snug">{t.removeHint}</p>
        <button
          type="button"
          onClick={() => {
            onClose();
            removeProject(project.id);
          }}
          className="cursor-pointer rounded-md border border-err/40 bg-transparent px-2.5 py-1.5 text-[12px] text-err hover:bg-err/10"
        >
          {t.remove}
        </button>
      </div>
    </div>
  );
}

function IconChoice({
  label,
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
      aria-label={label}
      title={label}
      aria-pressed={selected}
      onClick={onClick}
      className={`grid size-9 cursor-pointer place-items-center rounded-lg border focus-visible:outline-2 focus-visible:outline-electric-400 ${
        selected
          ? "border-electric-400 bg-electric-400/15 text-ice"
          : "border-navy-800 bg-navy-950 text-ice/70 hover:border-electric-400/40 hover:text-ice"
      }`}
    >
      {children}
    </button>
  );
}
