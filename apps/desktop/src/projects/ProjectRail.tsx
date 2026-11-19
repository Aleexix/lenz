import { useState } from "react";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { useExplorerStore } from "@/stores/explorer-store";
import { useSettingsStore } from "@/stores/settings-store";
import { avatarOf, ProjectAvatar } from "./ProjectAvatar";
import { ProjectEditor } from "./ProjectEditor";
import { switchProject } from "./project-actions";

/**
 * Rail de proyectos de la vista Terminal (como Orca o los espacios de Slack): un ícono por
 * carpeta abierta. Clic cambia de proyecto; clic derecho edita su nombre, color e ícono; "+"
 * abre otra carpeta.
 */
export function ProjectRail() {
  const t = useT().projects;
  const projects = useSettingsStore((s) => s.settings.projects);
  const active = useSettingsStore((s) => s.settings.activeProject);
  const chooseRoot = useExplorerStore((s) => s.chooseRoot);
  const [editing, setEditing] = useState<{ id: string; top: number } | null>(null);
  const editingProject = projects.find((p) => p.id === editing?.id) ?? null;

  return (
    <nav
      aria-label={t.rail}
      className="relative flex w-16 flex-none flex-col items-center gap-2.5 border-navy-800 border-r bg-navy-975 py-3.5"
    >
      {projects.map((project) => {
        const on = project.id === active;
        return (
          <div key={project.id} className="relative flex items-center">
            {/* Marca del proyecto a la vista, pegada al borde del rail. */}
            <span
              aria-hidden
              className={`absolute -left-3 w-1 rounded-r bg-ice transition-[height] duration-150 motion-reduce:transition-none ${on ? "h-7" : "h-0"}`}
            />
            <button
              type="button"
              aria-label={project.name}
              aria-current={on ? "true" : undefined}
              title={`${project.name}\n${project.path}\n${t.hint}`}
              onClick={() => switchProject(project.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                const nav = e.currentTarget.closest("nav");
                const top =
                  e.currentTarget.getBoundingClientRect().top -
                  (nav?.getBoundingClientRect().top ?? 0);
                setEditing({ id: project.id, top });
              }}
              className="cursor-pointer rounded-xl border-0 bg-transparent p-0 transition-transform hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              style={
                on
                  ? { boxShadow: `0 0 0 3px color-mix(in srgb, ${project.color} 25%, transparent)` }
                  : undefined
              }
            >
              <ProjectAvatar {...avatarOf(project)} size={40} filled={on} />
            </button>
          </div>
        );
      })}

      {projects.length > 0 && <span aria-hidden className="my-0.5 h-px w-7 bg-navy-800" />}
      <button
        type="button"
        aria-label={t.add}
        title={t.add}
        disabled={!hasBackend()}
        onClick={() => void chooseRoot()}
        className="grid size-10 cursor-pointer place-items-center rounded-xl border-[1.5px] border-[color-mix(in_srgb,var(--color-electric-400)_35%,var(--color-navy-800))] border-dashed bg-transparent text-ice/60 hover:border-electric-400 hover:text-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:opacity-40"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      {editingProject && editing && (
        <ProjectEditor
          project={editingProject}
          top={editing.top}
          onClose={() => setEditing(null)}
        />
      )}
    </nav>
  );
}
