import { Check, FolderPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { useExplorerStore } from "@/stores/explorer-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { avatarOf, ProjectAvatar } from "./ProjectAvatar";
import { ProjectEditor } from "./ProjectEditor";
import { switchProject } from "./project-actions";
import { type AgentBadge, agentBadges } from "./project-sessions";
import type { Project } from "./projects";

/** Espera antes de la primera tarjeta; después, mientras se recorre el rail, salen al instante. */
const CARD_DELAY = 450;

/**
 * Proyectos dentro del rail de la app (como los espacios de Slack): ícono y nombre de cada carpeta
 * abierta. Clic cambia de proyecto; clic derecho lo personaliza; "+" abre otra carpeta. Al pasar
 * el mouse, una tarjeta con la ruta y los avisos de sus agentes.
 */
export function ProjectRail() {
  const t = useT().projects;
  const projects = useSettingsStore((s) => s.settings.projects);
  const active = useSettingsStore((s) => s.settings.activeProject);
  const chooseRoot = useExplorerStore((s) => s.chooseRoot);
  const [editing, setEditing] = useState<{ id: string; top: number } | null>(null);
  const editingProject = projects.find((p) => p.id === editing?.id) ?? null;
  const sessions = useSessionsStore((s) => s.sessions);
  const doneUnseen = useSessionsStore((s) => s.doneUnseen);
  const assigned = useWorkspaceStore((s) => s.assigned);
  const badges = agentBadges(sessions, projects, assigned, active, doneUnseen);
  const rootRef = useRef<HTMLDivElement>(null);
  const card = useHoverCard();

  return (
    <div ref={rootRef} className="relative flex min-h-0 w-full flex-col items-center">
      <ul
        aria-label={t.rail}
        className="m-0 flex min-h-0 w-full list-none flex-col items-center gap-1 overflow-y-auto p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {projects.map((project) => {
          const on = project.id === active;
          const badge = badges.get(project.id);
          const status = badge ? badgeLabel(badge, t) : null;
          return (
            <li key={project.id}>
              <button
                type="button"
                aria-label={status ? `${project.name} · ${status}` : project.name}
                aria-current={on ? "true" : undefined}
                onClick={() => switchProject(project.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  card.hide();
                  const top =
                    e.currentTarget.getBoundingClientRect().top -
                    (rootRef.current?.getBoundingClientRect().top ?? 0);
                  setEditing({ id: project.id, top });
                }}
                onPointerEnter={(e) => !editing && card.show(project.id, e.currentTarget)}
                onPointerLeave={card.hide}
                onFocus={(e) => !editing && card.show(project.id, e.currentTarget)}
                onBlur={card.hide}
                className="group relative flex w-[60px] cursor-pointer flex-col items-center gap-1 rounded-lg border-0 bg-transparent px-0.5 pt-1.5 pb-[5px] transition-[scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] motion-reduce:transition-none"
              >
                {/* La marca del borde del rail (como Terminal y Lienzo): asoma corta al pasar el
                mouse y crece entera en el proyecto a la vista. Solo cambia de escala. */}
                <span
                  aria-hidden
                  className={`absolute top-[11px] -left-1 h-[22px] w-[3px] origin-left rounded-r bg-ice transition-[scale,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    on
                      ? "scale-100 opacity-100"
                      : "scale-x-100 scale-y-0 opacity-0 group-hover:scale-y-[0.4] group-hover:opacity-60"
                  }`}
                />
                <span className="relative">
                  <ProjectAvatar {...avatarOf(project)} size={32} filled={on} />
                  {badge && <Badge badge={badge} />}
                </span>
                <span
                  title={project.name}
                  className={`block w-full truncate text-center font-medium text-[10px] leading-[1.2] tracking-[-0.01em] transition-colors duration-150 ${on ? "text-ice" : "text-ice/60 group-hover:text-ice"}`}
                >
                  {project.name}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        aria-label={t.add}
        title={t.add}
        disabled={!hasBackend()}
        onClick={() => void chooseRoot()}
        className="mt-1 grid size-[38px] flex-none cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-ice/60 transition-[background-color,color,scale] duration-150 ease-out hover:bg-navy-900 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] disabled:cursor-default disabled:opacity-40 motion-reduce:transition-none"
      >
        <FolderPlus aria-hidden="true" className="size-[18px]" />
      </button>

      {card.state && !editing && (
        <ProjectCard
          project={projects.find((p) => p.id === card.state?.id) ?? null}
          badge={badges.get(card.state.id)}
          top={card.state.top}
          left={card.state.left}
        />
      )}

      {editingProject && editing && (
        <ProjectEditor
          project={editingProject}
          top={editing.top}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Tarjeta al pasar el mouse: espera la primera vez y luego sale al instante (como los tooltips). */
function useHoverCard() {
  const [state, setState] = useState<{ id: string; top: number; left: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const warm = useRef(false);
  const cool = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(cool.current);
    },
    [],
  );
  const show = (id: string, el: HTMLElement) => {
    window.clearTimeout(timer.current);
    window.clearTimeout(cool.current);
    const r = el.getBoundingClientRect();
    const open = () => {
      warm.current = true;
      setState({ id, top: r.top, left: r.right + 8 });
    };
    if (warm.current) open();
    else timer.current = window.setTimeout(open, CARD_DELAY);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setState(null);
    cool.current = window.setTimeout(() => {
      warm.current = false;
    }, 600);
  };
  return { state, show, hide };
}

function ProjectCard({
  project,
  badge,
  top,
  left,
}: {
  project: Project | null;
  badge: AgentBadge | undefined;
  top: number;
  left: number;
}) {
  const t = useT().projects;
  if (!project) return null;
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 flex w-[256px] flex-col gap-2 rounded-xl border border-navy-800 bg-navy-900 p-3 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
      style={{ top, left }}
    >
      <div className="flex items-center gap-2.5">
        <ProjectAvatar {...avatarOf(project)} size={28} />
        <div className="min-w-0">
          <p className="m-0 truncate font-semibold text-[13px] text-ice">{project.name}</p>
          <p className="m-0 truncate font-mono text-[11px] text-ice/60">{project.path}</p>
        </div>
      </div>
      {badge ? (
        <div className="flex flex-col gap-1 text-[12px] text-ice/80">
          {badge.needsYou > 0 && (
            <span className="flex items-center gap-2">
              <span className="grid size-3.5 place-items-center rounded-full bg-warn font-bold text-[9px] text-navy-975">
                !
              </span>
              {t.needsYou(badge.needsYou)}
            </span>
          )}
          {badge.done && (
            <span className="flex items-center gap-2">
              <Check aria-hidden="true" className="size-3.5 text-ok" />
              {t.agentDone}
            </span>
          )}
        </div>
      ) : (
        <p className="m-0 text-[12px] text-ice/60">{t.noAlerts}</p>
      )}
      <p className="m-0 border-navy-800 border-t pt-2 text-[11px] text-ice/60">{t.hint}</p>
    </div>
  );
}

function badgeLabel(badge: AgentBadge, t: ReturnType<typeof useT>["projects"]): string {
  const parts: string[] = [];
  if (badge.needsYou > 0) parts.push(t.needsYou(badge.needsYou));
  if (badge.done) parts.push(t.agentDone);
  return parts.join(" · ");
}

/**
 * Aviso sobre el ícono del proyecto: cuántos agentes te necesitan (ámbar, con número) o, si
 * ninguno, un check verde porque alguno terminó. Forma y color: se distingue sin ver el color.
 */
function Badge({ badge }: { badge: AgentBadge }) {
  if (badge.needsYou > 0) {
    return (
      <span
        aria-hidden
        className="pointer-events-none absolute -top-1.5 -right-2 grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 font-mono font-semibold text-[10px] text-navy-975 leading-none shadow-[0_0_0_2px_var(--color-navy-975)]"
      >
        {badge.needsYou}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -top-1 -right-1.5 grid size-3.5 place-items-center rounded-full bg-ok text-navy-975 shadow-[0_0_0_2px_var(--color-navy-975)]"
    >
      <Check className="size-2.5" strokeWidth={3} />
    </span>
  );
}
