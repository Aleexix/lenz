import { create } from "zustand";
import { hasBackend, loadWorkspace, saveWorkspace } from "@/lib/ipc";
import type { DropZone, PaneNode, SplitPath } from "@/terminal/pane-layout";
import { setRatio } from "@/terminal/pane-layout";
import {
  addToCluster,
  cycleTab,
  emptyGroups,
  focusGroup,
  mergeGroup,
  moveCluster,
  moveTab,
  newCluster,
  nextClusterId,
  removeFromCluster,
  selectTab,
  splitWithCluster,
  splitWithTab,
  syncSessions,
  type TabCluster,
  type TabGroups,
  toggleCluster,
  ungroup,
  updateCluster,
} from "@/terminal/tab-groups";
import { parseWorkspace, serializeWorkspace } from "@/terminal/workspace-persistence";

export type WorkspaceView = "terminal" | "canvas" | "notes" | "board" | "settings";

type WorkspaceState = TabGroups & {
  /** Vista elegida en la barra lateral. */
  view: WorkspaceView;
  /**
   * Agente de cada sesión abierta desde la vista Terminal (`claude`, `codex`…), para el ícono de
   * su pestaña. Las que no están aquí se reconocen por el nombre del perfil, o son una shell.
   */
  providers: Record<string, string>;
  /** Proyecto cuyas pestañas se están viendo (`""`: ninguno todavía). */
  project: string;
  /** Pestañas guardadas de los demás proyectos, para volver a ellas como estaban. */
  byProject: Record<string, TabGroups>;
  /**
   * Proyecto de las sesiones que no están dentro de la carpeta de ningún proyecto (p. ej. un
   * agente con carpeta fija): el que se estaba viendo cuando aparecieron.
   */
  assigned: Record<string, string>;
  /**
   * Sube cada vez que llega del daemon la vista guardada del proyecto a la vista: la pantalla
   * vuelve a ajustar las pestañas a las sesiones vivas (las guardadas que ya no existen se van).
   */
  restoredAt: number;
  setView: (view: WorkspaceView) => void;
  /** Ajusta las pestañas a las sesiones vivas del proyecto a la vista (ver `syncSessions`). */
  syncTabs: (aliveIds: string[]) => void;
  /** Olvida lo que se recordaba de las sesiones que ya no existen (todas, de todos los proyectos). */
  forget: (aliveIds: string[]) => void;
  selectTab: (sessionId: string) => void;
  focusGroup: (groupId: string) => void;
  moveTab: (sessionId: string, groupId: string, index: number) => void;
  splitWithTab: (sessionId: string, groupId: string, zone: DropZone) => void;
  mergeGroup: (groupId: string) => void;
  cycleTab: (step: 1 | -1) => void;
  /** Grupos de pestañas del navegador (ver `tab-groups.ts`). Devuelve el id del grupo nuevo. */
  newCluster: (sessionId: string) => string | null;
  addToCluster: (sessionId: string, clusterId: string) => void;
  removeFromCluster: (sessionId: string) => void;
  updateCluster: (clusterId: string, patch: Partial<Pick<TabCluster, "name" | "color">>) => void;
  toggleCluster: (clusterId: string) => void;
  ungroup: (clusterId: string) => void;
  /** Mueve el grupo del navegador entero (al arrastrar su etiqueta). */
  moveCluster: (clusterId: string, groupId: string, index: number) => void;
  splitWithCluster: (clusterId: string, groupId: string, zone: DropZone) => void;
  setRatio: (path: SplitPath, ratio: number) => void;
  setProvider: (sessionId: string, provider: string) => void;
  /** Cambia las pestañas a las del proyecto `key` (guarda las del actual). */
  switchProject: (key: string) => void;
  assign: (sessionIds: string[], key: string) => void;
};

/** Solo la parte de `TabGroups` (lo que se guarda por proyecto). */
const pickGroups = (s: TabGroups): TabGroups => ({
  groups: s.groups,
  clusters: s.clusters,
  clusterOf: s.clusterOf,
  layout: s.layout,
  focus: s.focus,
  seq: s.seq,
});

/** Estado de UI de la pantalla de trabajo (no es estado del dominio). */
export const useWorkspaceStore = create<WorkspaceState>((set) => {
  /** Aplica una función pura de `tab-groups.ts`; no notifica si no cambió nada. */
  const apply = (f: (s: TabGroups) => TabGroups) =>
    set((s) => {
      const next = f(s);
      return next === s ? s : pickGroups(next);
    });

  return {
    ...emptyGroups(),
    view: "terminal",
    providers: {},
    project: "",
    byProject: {},
    assigned: {},
    restoredAt: 0,

    setView: (view) => set({ view }),
    // Solo las pestañas del proyecto a la vista: lo que se recuerda de las sesiones (agente,
    // proyecto) se limpia aparte, con todas las sesiones vivas (`forget`).
    syncTabs: (aliveIds) => apply((s) => syncSessions(s, aliveIds)),
    forget: (aliveIds) =>
      set((s) => {
        const alive = new Set(aliveIds);
        const keep = <T>(map: Record<string, T>) =>
          Object.fromEntries(Object.entries(map).filter(([id]) => alive.has(id)));
        const stale = [...Object.keys(s.providers), ...Object.keys(s.assigned)].some(
          (id) => !alive.has(id),
        );
        return stale ? { providers: keep(s.providers), assigned: keep(s.assigned) } : s;
      }),
    selectTab: (sessionId) => apply((s) => selectTab(s, sessionId)),
    focusGroup: (groupId) => apply((s) => focusGroup(s, groupId)),
    moveTab: (sessionId, groupId, index) => apply((s) => moveTab(s, sessionId, groupId, index)),
    splitWithTab: (sessionId, groupId, zone) =>
      apply((s) => splitWithTab(s, sessionId, groupId, zone)),
    mergeGroup: (groupId) => apply((s) => mergeGroup(s, groupId)),
    cycleTab: (step) => apply((s) => cycleTab(s, step)),
    newCluster: (sessionId) => {
      let id: string | null = null;
      apply((s) => {
        const next = newCluster(s, sessionId);
        if (next !== s) id = nextClusterId(s);
        return next;
      });
      return id;
    },
    addToCluster: (sessionId, clusterId) => apply((s) => addToCluster(s, sessionId, clusterId)),
    removeFromCluster: (sessionId) => apply((s) => removeFromCluster(s, sessionId)),
    updateCluster: (clusterId, patch) => apply((s) => updateCluster(s, clusterId, patch)),
    toggleCluster: (clusterId) => apply((s) => toggleCluster(s, clusterId)),
    ungroup: (clusterId) => apply((s) => ungroup(s, clusterId)),
    moveCluster: (clusterId, groupId, index) =>
      apply((s) => moveCluster(s, clusterId, groupId, index)),
    splitWithCluster: (clusterId, groupId, zone) =>
      apply((s) => splitWithCluster(s, clusterId, groupId, zone)),
    setRatio: (path, ratio) =>
      set((s) => {
        const layout: PaneNode = setRatio(s.layout, path, ratio);
        return layout === s.layout ? s : { layout };
      }),
    setProvider: (sessionId, provider) =>
      set((s) => ({ providers: { ...s.providers, [sessionId]: provider } })),
    switchProject: (key) => {
      set((s) => {
        if (key === s.project) return s;
        const byProject = { ...s.byProject, [s.project]: pickGroups(s) };
        const next = byProject[key] ?? emptyGroups();
        return { ...next, byProject, project: key };
      });
      void restore(key);
    },
    assign: (sessionIds, key) =>
      set((s) => {
        const fresh = sessionIds.filter((id) => s.assigned[id] !== key);
        if (fresh.length === 0) return s;
        const assigned = { ...s.assigned };
        for (const id of fresh) assigned[id] = key;
        return { assigned };
      }),
  };
});

// ---------------------------------------------------------------------------------------------
// Guardado en el daemon: la vista Terminal de cada proyecto (ver ADR 0006)
// ---------------------------------------------------------------------------------------------

/** Proyectos cuya vista guardada ya se leyó del daemon: solo esos se guardan (no se pisa una buena). */
const restored = new Set<string>();
const loading = new Set<string>();

const allTabs = (s: TabGroups) => Object.values(s.groups).flatMap((g) => g.tabs);

/**
 * Trae del daemon la vista guardada del proyecto `key` (una vez por arranque) y la junta con lo
 * que ya hay: manda lo guardado (paneles, orden, grupos) y las pestañas que no estaban se suman
 * al final del panel con el foco. Las sesiones que ya no existen se quitan después, al ajustar a
 * las vivas (`restoredAt`).
 */
async function restore(key: string) {
  if (!hasBackend() || restored.has(key) || loading.has(key)) return;
  loading.add(key);
  let saved: TabGroups | null = null;
  try {
    const json = await loadWorkspace(key);
    saved = json ? parseWorkspace(json) : null;
  } catch (error) {
    // Sin leer lo guardado no se guarda nada (se reintenta al volver a este proyecto).
    console.warn("load_workspace", error);
    return;
  } finally {
    loading.delete(key);
  }
  restored.add(key);
  if (!saved) return;
  const from = saved;
  const merge = (current: TabGroups) => syncSessions(from, [...allTabs(from), ...allTabs(current)]);
  useWorkspaceStore.setState((s) => {
    if (s.project === key) return { ...pickGroups(merge(s)), restoredAt: s.restoredAt + 1 };
    const other = s.byProject[key];
    return { byProject: { ...s.byProject, [key]: other ? merge(other) : from } };
  });
}

// Un momento después del último cambio, la vista del proyecto va al daemon.
const SAVE_DELAY_MS = 600;
let pending: { key: string; document: string } | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function flushSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const job = pending;
  pending = null;
  if (!job) return;
  saveWorkspace(job.key, job.document).catch((error: unknown) =>
    console.warn("save_workspace", error),
  );
}

useWorkspaceStore.subscribe((s, prev) => {
  const changed =
    s.groups !== prev.groups ||
    s.clusters !== prev.clusters ||
    s.clusterOf !== prev.clusterOf ||
    s.layout !== prev.layout ||
    s.focus !== prev.focus;
  // Lo pendiente del proyecto que se deja sale ya (aunque el nuevo todavía no se haya leído).
  if (pending && pending.key !== s.project) flushSave();
  if (!changed || !restored.has(s.project)) return;
  pending = { key: s.project, document: serializeWorkspace(s) };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
});

if (typeof window !== "undefined") window.addEventListener("pagehide", flushSave);
