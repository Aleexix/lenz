import type { SessionInfo } from "@/lib/ipc";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { type Project, projectForPath } from "./projects";

/**
 * Proyecto de una sesión: el de la carpeta donde arrancó; si no está en ninguno (p. ej. un
 * agente con carpeta fija), el que se le asignó al aparecer (`assigned`). `undefined`: todavía
 * no se sabe (se queda en el que se está viendo).
 */
export function projectOfSession(
  session: SessionInfo,
  projects: Project[],
  assigned: Record<string, string>,
): string | undefined {
  return projectForPath(projects, session.cwd)?.id ?? assigned[session.id];
}

/** Las sesiones del proyecto que se está viendo (en Terminal y en el Lienzo). */
export function sessionsOfActiveProject(sessions: SessionInfo[]): SessionInfo[] {
  const { projects, activeProject } = useSettingsStore.getState().settings;
  const { assigned } = useWorkspaceStore.getState();
  const key = activeProject ?? "";
  return sessions.filter((s) => (projectOfSession(s, projects, assigned) ?? key) === key);
}

/** Avisos de los agentes de un proyecto, para su ícono en el rail. */
export type AgentBadge = {
  /** Agentes que esperan tu respuesta. */
  needsYou: number;
  /** Algún agente terminó su turno y todavía no miraste su pestaña. */
  done: boolean;
};

/**
 * Avisos de los agentes por proyecto (solo de los que no se están viendo: en el que se ve, ya
 * lo dicen las pestañas). Una sesión sin proyecto conocido es del que se está viendo.
 */
export function agentBadges(
  sessions: SessionInfo[],
  projects: Project[],
  assigned: Record<string, string>,
  activeProject: string | null,
  doneUnseen: Record<string, true>,
): Map<string, AgentBadge> {
  const badges = new Map<string, AgentBadge>();
  for (const session of sessions) {
    if (session.exited) continue;
    const needs = session.agentState === "needsInput";
    const done = session.agentState === "done" && !!doneUnseen[session.id];
    if (!needs && !done) continue;
    const project = projectOfSession(session, projects, assigned) ?? activeProject;
    if (!project || project === activeProject) continue;
    const badge = badges.get(project) ?? { needsYou: 0, done: false };
    if (needs) badge.needsYou += 1;
    if (done) badge.done = true;
    badges.set(project, badge);
  }
  return badges;
}

/** Carpeta del proyecto que se está viendo (donde arrancan sus terminales nuevas). */
export function activeProjectPath(): string | null {
  const { projects, activeProject, explorerRoot } = useSettingsStore.getState().settings;
  return projects.find((p) => p.id === activeProject)?.path ?? explorerRoot;
}

/** Id del lienzo del proyecto que se está viendo. Sin proyectos, el de siempre (`"main"`). */
export const LEGACY_CANVAS = "main";
export const canvasIdOf = (activeProject: string | null) => activeProject ?? LEGACY_CANVAS;
