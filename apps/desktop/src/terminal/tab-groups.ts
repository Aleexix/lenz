/**
 * Grupos de pestañas de la vista Terminal, como los grupos de editores de VS Code: cada panel de
 * la vista dividida tiene sus propias pestañas (una por sesión del daemon) y su pestaña activa.
 *
 * Funciones puras sobre `TabGroups`: el store (`workspace-store.ts`) solo las aplica.
 */
import {
  type DropZone,
  dropOnPane,
  leaf,
  leaves,
  MAX_PANES,
  type PaneNode,
  removePane,
} from "./pane-layout";

export type TabGroup = {
  /** Sesiones del grupo, en el orden de sus pestañas. */
  tabs: string[];
  active: string | null;
};

export type TabGroups = {
  groups: Record<string, TabGroup>;
  /** Dónde va cada grupo: una hoja por grupo. */
  layout: PaneNode;
  /** Grupo con el foco: ahí se abren las terminales nuevas y van los atajos. */
  focus: string;
  /** Para dar ids nuevos a los grupos (`g1`, `g2`…). */
  seq: number;
};

export function emptyGroups(): TabGroups {
  return { groups: { g0: { tabs: [], active: null } }, layout: leaf("g0"), focus: "g0", seq: 1 };
}

/** Grupo que tiene la sesión, o `null`. */
function groupOf(state: TabGroups, sessionId: string): string | null {
  for (const [id, group] of Object.entries(state.groups)) {
    if (group.tabs.includes(sessionId)) return id;
  }
  return null;
}

/** Sesión activa del grupo con el foco. */
export function activeSession(state: TabGroups): string | null {
  return state.groups[state.focus]?.active ?? null;
}

/** Sesiones que se ven ahora: la activa de cada grupo. */
export function visibleSessions(state: TabGroups): string[] {
  return leaves(state.layout).flatMap((id) => {
    const active = state.groups[id]?.active;
    return active ? [active] : [];
  });
}

/** Quita una pestaña de su grupo; si era la activa, pasa a la vecina. */
function withoutTab(group: TabGroup, sessionId: string): TabGroup {
  const at = group.tabs.indexOf(sessionId);
  if (at === -1) return group;
  const tabs = group.tabs.filter((id) => id !== sessionId);
  const active =
    group.active === sessionId ? (tabs[Math.min(at, tabs.length - 1)] ?? null) : group.active;
  return { tabs, active };
}

function without(groups: Record<string, TabGroup>, id: string): Record<string, TabGroup> {
  return Object.fromEntries(Object.entries(groups).filter(([key]) => key !== id));
}

/** Quita los grupos vacíos (salvo el último que quede) y deja el foco en uno que exista. */
function prune(state: TabGroups): TabGroups {
  let { layout, groups, focus } = state;
  for (const id of leaves(layout)) {
    const group = groups[id];
    if (group && group.tabs.length > 0) continue;
    const rest = removePane(layout, id);
    if (!rest) continue;
    layout = rest;
    groups = without(groups, id);
  }
  if (!groups[focus]) focus = leaves(layout)[0] ?? focus;
  return { ...state, layout, groups, focus };
}

/**
 * Ajusta los grupos a las sesiones vivas: quita las que ya no existen y suma las nuevas al
 * final del grupo con el foco, sin cambiar el orden que eligió el usuario.
 */
export function syncSessions(state: TabGroups, aliveIds: string[]): TabGroups {
  const alive = new Set(aliveIds);
  const known = new Set<string>();
  const groups: Record<string, TabGroup> = {};
  let changed = false;
  for (const [id, group] of Object.entries(state.groups)) {
    let next = group;
    for (const sessionId of group.tabs) {
      if (alive.has(sessionId)) known.add(sessionId);
      else next = withoutTab(next, sessionId);
    }
    if (next !== group) changed = true;
    groups[id] = next;
  }
  const fresh = aliveIds.filter((id) => !known.has(id));
  if (fresh.length > 0) {
    const target = groups[state.focus] ?? { tabs: [], active: null };
    groups[state.focus] = {
      tabs: [...target.tabs, ...fresh],
      active: target.active ?? fresh[fresh.length - 1] ?? null,
    };
    changed = true;
  }
  return changed ? prune({ ...state, groups }) : state;
}

/** Muestra una pestaña en su grupo y le da el foco a ese grupo. */
export function selectTab(state: TabGroups, sessionId: string): TabGroups {
  const id = groupOf(state, sessionId);
  const group = id ? state.groups[id] : undefined;
  if (!id || !group) return state;
  if (group.active === sessionId && state.focus === id) return state;
  return {
    ...state,
    focus: id,
    groups: { ...state.groups, [id]: { ...group, active: sessionId } },
  };
}

export function focusGroup(state: TabGroups, groupId: string): TabGroups {
  return state.groups[groupId] && state.focus !== groupId ? { ...state, focus: groupId } : state;
}

/** Mueve una pestaña al grupo `to`, en la posición `index` (antes de la que hoy está ahí). */
export function moveTab(state: TabGroups, sessionId: string, to: string, index: number): TabGroups {
  const from = groupOf(state, sessionId);
  const target = state.groups[to];
  if (!from || !target) return state;
  const groups = { ...state.groups };
  let tabs = target.tabs;
  let at = index;
  if (from === to) {
    const old = tabs.indexOf(sessionId);
    // Al sacarla, las de después se corren un lugar.
    if (old < index) at -= 1;
    tabs = tabs.filter((id) => id !== sessionId);
  } else {
    groups[from] = withoutTab(groups[from] as TabGroup, sessionId);
  }
  at = Math.max(0, Math.min(at, tabs.length));
  groups[to] = { tabs: [...tabs.slice(0, at), sessionId, ...tabs.slice(at)], active: sessionId };
  return prune({ ...state, groups, focus: to });
}

/**
 * Lleva una pestaña al borde `zone` del grupo `target`: crea un grupo nuevo a ese lado.
 * `center` la mueve al final de ese grupo. No hace nada si ya hay 4 grupos o si es la única
 * pestaña de su propio grupo (no hay qué dividir).
 */
export function splitWithTab(
  state: TabGroups,
  sessionId: string,
  target: string,
  zone: DropZone,
): TabGroups {
  const from = groupOf(state, sessionId);
  const targetGroup = state.groups[target];
  if (!from || !targetGroup) return state;
  if (zone === "center") {
    return from === target ? state : moveTab(state, sessionId, target, targetGroup.tabs.length);
  }
  if (leaves(state.layout).length >= MAX_PANES) return state;
  if (from === target && targetGroup.tabs.length === 1) return state;
  const id = `g${state.seq}`;
  const groups = { ...state.groups };
  groups[from] = withoutTab(groups[from] as TabGroup, sessionId);
  groups[id] = { tabs: [sessionId], active: sessionId };
  const layout = dropOnPane(state.layout, target, id, zone);
  return prune({ ...state, groups, layout, focus: id, seq: state.seq + 1 });
}

/** Saca un grupo de la vista dividida: sus pestañas pasan al grupo vecino (no se cierran). */
export function mergeGroup(state: TabGroups, groupId: string): TabGroups {
  const ids = leaves(state.layout);
  const group = state.groups[groupId];
  const at = ids.indexOf(groupId);
  if (!group || ids.length < 2) return state;
  const neighbour = ids[at === 0 ? 1 : at - 1] as string;
  const into = state.groups[neighbour] as TabGroup;
  const layout = removePane(state.layout, groupId) ?? state.layout;
  const groups = without(state.groups, groupId);
  groups[neighbour] = { tabs: [...into.tabs, ...group.tabs], active: group.active ?? into.active };
  return { ...state, groups, layout, focus: neighbour };
}

/** Pestaña vecina dentro del grupo con el foco, dando la vuelta en los extremos. */
export function cycleTab(state: TabGroups, step: 1 | -1): TabGroups {
  const group = state.groups[state.focus];
  if (!group || group.tabs.length < 2) return state;
  const at = group.active ? group.tabs.indexOf(group.active) : -1;
  const next = group.tabs[(at + step + group.tabs.length) % group.tabs.length];
  return next ? selectTab(state, next) : state;
}
