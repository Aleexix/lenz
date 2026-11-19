import { pathKey } from "@/explorer/git-index";
import { useExplorerStore } from "@/stores/explorer-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { MAX_PROJECTS, newProject, type Project } from "./projects";

/**
 * Agregar, cambiar, editar y quitar proyectos. Los proyectos viven en los ajustes (los guarda
 * el daemon); cada uno tiene sus propias pestañas en `workspace-store` y su carpeta en el
 * explorador.
 */

const settings = () => useSettingsStore.getState().settings;

/** Muestra un proyecto: su carpeta, sus archivos abiertos y sus pestañas. */
export function switchProject(id: string | null) {
  const from = settings().activeProject ?? "";
  const project = settings().projects.find((p) => p.id === id) ?? null;
  const to = project?.id ?? "";
  useSettingsStore.getState().update({ activeProject: project?.id ?? null });
  useWorkspaceStore.getState().switchProject(to);
  useExplorerStore.getState().openProject(from, to, project?.path ?? null);
}

/** Abre una carpeta como proyecto (o vuelve al que ya la tiene) y lo muestra. */
export function addProject(path: string): Project | null {
  const { projects } = settings();
  const existing = projects.find((p) => pathKey(p.path) === pathKey(path));
  if (existing) {
    switchProject(existing.id);
    return existing;
  }
  if (projects.length >= MAX_PROJECTS) return null;
  const project = newProject(path, projects, `p-${Date.now().toString(36)}`);
  useSettingsStore.getState().update({ projects: [...projects, project] });
  switchProject(project.id);
  return project;
}

export function updateProject(id: string, patch: Partial<Omit<Project, "id" | "path">>) {
  const projects = settings().projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
  useSettingsStore.getState().update({ projects });
}

/** Saca el proyecto de Lenz. Sus terminales no se cierran: pasan al proyecto que quede a la vista. */
export function removeProject(id: string) {
  const { projects, activeProject } = settings();
  const rest = projects.filter((p) => p.id !== id);
  useSettingsStore.getState().update({ projects: rest });
  if (activeProject === id) switchProject(rest[0]?.id ?? null);
}
