/**
 * Grupos de pestañas de la vista Terminal, como los grupos de editores de VS Code: cada panel de
 * la vista dividida tiene sus propias pestañas (una por sesión del daemon) y su pestaña activa.
 *
 * Dentro de un panel, las pestañas se pueden juntar además en *clusters*, como los grupos de
 * pestañas de un navegador: con nombre y color, seguidas en la barra, y se pueden contraer.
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

/** Colores de los grupos del navegador, en el orden en que se reparten. */
export const TAB_COLORS = [
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
  "grey",
] as const;
export type TabColor = (typeof TAB_COLORS)[number];

/** Grupo de pestañas al estilo del navegador: vive dentro de un solo panel. */
export type TabCluster = {
  /** Puede quedar vacío: entonces la etiqueta es solo el color. */
  name: string;
  color: TabColor;
  /** Contraído: solo se ve la etiqueta del grupo. */
  collapsed: boolean;
};

export type TabGroups = {
  groups: Record<string, TabGroup>;
  /** Grupos de pestañas del navegador (`c1`, `c2`…). */
  clusters: Record<string, TabCluster>;
  /** Grupo del navegador de cada sesión que está en uno. */
  clusterOf: Record<string, string>;
  /** Dónde va cada grupo: una hoja por grupo. */
  layout: PaneNode;
  /** Grupo con el foco: ahí se abren las terminales nuevas y van los atajos. */
  focus: string;
  /** Para dar ids nuevos a los grupos (`g1`, `g2`…) y a los del navegador (`c1`…). */
  seq: number;
};

export function emptyGroups(): TabGroups {
  return {
    groups: { g0: { tabs: [], active: null } },
    clusters: {},
    clusterOf: {},
    layout: leaf("g0"),
    focus: "g0",
    seq: 1,
  };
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

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  return Object.fromEntries(Object.entries(map).filter(([key]) => key !== id));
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
  return changed ? tidy(prune({ ...state, groups })) : state;
}

/** Muestra una pestaña en su grupo y le da el foco a ese grupo (y expande su grupo contraído). */
export function selectTab(state: TabGroups, sessionId: string): TabGroups {
  const id = groupOf(state, sessionId);
  const group = id ? state.groups[id] : undefined;
  if (!id || !group) return state;
  const clusters = expandFor(state, sessionId);
  if (group.active === sessionId && state.focus === id && clusters === state.clusters) return state;
  return {
    ...state,
    clusters,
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
  const moved = { ...state, groups, clusterOf: settle(state, groups, to, sessionId), focus: to };
  return tidy(prune({ ...moved, clusters: expandFor(moved, sessionId) }));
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
  const clusterOf = settle(state, groups, id, sessionId);
  return tidy(prune({ ...state, groups, clusterOf, layout, focus: id, seq: state.seq + 1 }));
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
  return tidy({ ...state, groups, layout, focus: neighbour });
}

/** Pestaña vecina dentro del grupo con el foco, dando la vuelta en los extremos. */
export function cycleTab(state: TabGroups, step: 1 | -1): TabGroups {
  const group = state.groups[state.focus];
  if (!group) return state;
  // Las de un grupo contraído no cuentan (como en el navegador), salvo la que está a la vista.
  const tabs = group.tabs.filter((id) => id === group.active || !isHidden(state, id));
  if (tabs.length < 2) return state;
  const at = group.active ? tabs.indexOf(group.active) : -1;
  const next = tabs[(at + step + tabs.length) % tabs.length];
  return next ? selectTab(state, next) : state;
}

// ---------------------------------------------------------------------------------------------
// Grupos de pestañas del navegador (`clusters`)
// ---------------------------------------------------------------------------------------------

/** La pestaña está dentro de un grupo contraído. */
export function isHidden(state: Pick<TabGroups, "clusters" | "clusterOf">, sessionId: string) {
  const id = state.clusterOf[sessionId];
  return id !== undefined && state.clusters[id]?.collapsed === true;
}

/** Sesiones del grupo del navegador, en el orden de la barra. */
export function clusterTabs(state: TabGroups, clusterId: string): string[] {
  return Object.values(state.groups).flatMap((g) =>
    g.tabs.filter((id) => state.clusterOf[id] === clusterId),
  );
}

/** Expande el grupo contraído de la pestaña (al elegirla, se tiene que ver). */
function expandFor(state: TabGroups, sessionId: string): Record<string, TabCluster> {
  const id = state.clusterOf[sessionId];
  const cluster = id ? state.clusters[id] : undefined;
  if (!id || !cluster?.collapsed) return state.clusters;
  return { ...state.clusters, [id]: { ...cluster, collapsed: false } };
}

/**
 * A qué grupo del navegador queda una pestaña recién movida al panel `pane`: si cae entre dos del
 * mismo grupo, entra en ese; si queda pegada a una del suyo, o es la única de su grupo (el grupo
 * viaja con ella), sigue en el suyo; si no, sale.
 */
function settle(
  state: TabGroups,
  groups: Record<string, TabGroup>,
  pane: string,
  sessionId: string,
): Record<string, string> {
  const tabs = groups[pane]?.tabs ?? [];
  const at = tabs.indexOf(sessionId);
  const of = (id: string | undefined) => (id ? state.clusterOf[id] : undefined);
  const left = of(tabs[at - 1]);
  const right = of(tabs[at + 1]);
  const own = of(sessionId);
  const alone =
    own !== undefined &&
    !Object.entries(state.clusterOf).some(([id, c]) => c === own && id !== sessionId);
  if (left !== undefined && left === right) return { ...state.clusterOf, [sessionId]: left };
  if (own !== undefined && (left === own || right === own || alone)) return state.clusterOf;
  return own === undefined ? state.clusterOf : without(state.clusterOf, sessionId);
}

/**
 * Deja los grupos del navegador en orden: olvida las sesiones que ya no están, quita los grupos
 * vacíos y junta las pestañas de cada grupo (seguidas, donde está la primera). Un grupo vive en
 * un solo panel. Devuelve el mismo estado si no cambió nada.
 */
function tidy(state: TabGroups): TabGroups {
  const paneOf = new Map<string, string>();
  for (const [gid, g] of Object.entries(state.groups)) {
    for (const id of g.tabs) paneOf.set(id, gid);
  }
  const home = new Map<string, string>();
  const clusterOf: Record<string, string> = {};
  for (const [id, cid] of Object.entries(state.clusterOf)) {
    const pane = paneOf.get(id);
    if (!pane || !state.clusters[cid] || (home.get(cid) ?? pane) !== pane) continue;
    home.set(cid, pane);
    clusterOf[id] = cid;
  }
  let changed = Object.keys(clusterOf).length !== Object.keys(state.clusterOf).length;
  const clusters = Object.fromEntries(
    Object.entries(state.clusters).filter(([cid]) => home.has(cid)),
  );
  if (Object.keys(clusters).length !== Object.keys(state.clusters).length) changed = true;
  const groups: Record<string, TabGroup> = {};
  for (const [gid, g] of Object.entries(state.groups)) {
    const tabs: string[] = [];
    const placed = new Set<string>();
    for (const id of g.tabs) {
      const cid = clusterOf[id];
      if (cid === undefined) tabs.push(id);
      else if (!placed.has(cid)) {
        placed.add(cid);
        tabs.push(...g.tabs.filter((t) => clusterOf[t] === cid));
      }
    }
    const same = tabs.every((id, i) => id === g.tabs[i]);
    groups[gid] = same ? g : { ...g, tabs };
    if (!same) changed = true;
  }
  const tidied = changed ? { ...state, groups, clusters, clusterOf } : state;
  return reveal(tidied);
}

/**
 * Ninguna pestaña activa puede quedar dentro de un grupo contraído (pasa al cerrar o mover la
 * activa y que la vecina esté escondida): pasa a la visible más cercana, primero a la derecha.
 * Si no hay ninguna, se queda (se ve sola junto a la etiqueta del grupo, como al contraerlo).
 */
function reveal(state: TabGroups): TabGroups {
  let groups = state.groups;
  for (const [gid, g] of Object.entries(state.groups)) {
    const active = g.active;
    if (!active || !isHidden(state, active)) continue;
    const at = g.tabs.indexOf(active);
    const candidates = [...g.tabs.slice(at + 1), ...g.tabs.slice(0, at).reverse()];
    const next = candidates.find((id) => !isHidden(state, id));
    if (next) groups = { ...groups, [gid]: { ...g, active: next } };
  }
  return groups === state.groups ? state : { ...state, groups };
}

/** Id que va a tener el próximo grupo del navegador. */
export const nextClusterId = (state: TabGroups) => `c${state.seq}`;

/** Crea un grupo del navegador con esta pestaña (sale del que tuviera), con el primer color libre. */
export function newCluster(state: TabGroups, sessionId: string): TabGroups {
  if (!groupOf(state, sessionId)) return state;
  const id = nextClusterId(state);
  const used = new Set(Object.values(state.clusters).map((c) => c.color));
  const color =
    TAB_COLORS.find((c) => !used.has(c)) ??
    (TAB_COLORS[Object.keys(state.clusters).length % TAB_COLORS.length] as TabColor);
  return tidy({
    ...state,
    seq: state.seq + 1,
    clusters: { ...state.clusters, [id]: { name: "", color, collapsed: false } },
    clusterOf: { ...state.clusterOf, [sessionId]: id },
  });
}

/** Mete la pestaña al final del grupo `clusterId`; si el grupo está en otro panel, la lleva allá. */
export function addToCluster(state: TabGroups, sessionId: string, clusterId: string): TabGroups {
  const members = clusterTabs(state, clusterId);
  const last = members[members.length - 1];
  const pane = last ? groupOf(state, last) : null;
  if (!last || !pane || state.clusterOf[sessionId] === clusterId) return state;
  const tabs = state.groups[pane]?.tabs ?? [];
  const moved = moveTab(state, sessionId, pane, tabs.indexOf(last) + 1);
  const joined = { ...moved, clusterOf: { ...moved.clusterOf, [sessionId]: clusterId } };
  return tidy({ ...joined, clusters: expandFor(joined, sessionId) });
}

/** Saca la pestaña de su grupo del navegador y la deja justo a la derecha del grupo. */
export function removeFromCluster(state: TabGroups, sessionId: string): TabGroups {
  const cid = state.clusterOf[sessionId];
  const pane = groupOf(state, sessionId);
  const group = pane ? state.groups[pane] : undefined;
  if (!cid || !pane || !group) return state;
  const clusterOf = without(state.clusterOf, sessionId);
  const rest = group.tabs.filter((id) => id !== sessionId);
  let at = group.tabs.indexOf(sessionId);
  rest.forEach((id, i) => {
    if (state.clusterOf[id] === cid) at = i + 1;
  });
  const tabs = [...rest.slice(0, at), sessionId, ...rest.slice(at)];
  return tidy({ ...state, clusterOf, groups: { ...state.groups, [pane]: { ...group, tabs } } });
}

/** Cambia el nombre o el color de un grupo del navegador. */
export function updateCluster(
  state: TabGroups,
  clusterId: string,
  patch: Partial<Pick<TabCluster, "name" | "color">>,
): TabGroups {
  const cluster = state.clusters[clusterId];
  if (!cluster) return state;
  const next = { ...cluster, ...patch };
  if (next.name === cluster.name && next.color === cluster.color) return state;
  return { ...state, clusters: { ...state.clusters, [clusterId]: next } };
}

/**
 * Contrae o expande un grupo del navegador. Al contraerlo, si tenía la pestaña activa de su panel,
 * pasa a la vecina de fuera del grupo; si no hay ninguna fuera, no se contrae.
 */
export function toggleCluster(state: TabGroups, clusterId: string): TabGroups {
  const cluster = state.clusters[clusterId];
  const members = clusterTabs(state, clusterId);
  const first = members[0];
  const pane = first ? groupOf(state, first) : null;
  const group = pane ? state.groups[pane] : undefined;
  if (!cluster || !pane || !group) return state;
  const clusters = {
    ...state.clusters,
    [clusterId]: { ...cluster, collapsed: !cluster.collapsed },
  };
  if (cluster.collapsed || !group.active || !members.includes(group.active)) {
    return { ...state, clusters };
  }
  const start = group.tabs.indexOf(first as string);
  const end = start + members.length - 1;
  // Primero la de la derecha del grupo, después la de la izquierda (como el navegador).
  const candidates = [...group.tabs.slice(end + 1), ...group.tabs.slice(0, start).reverse()];
  const next = candidates.find((id) => !isHidden(state, id));
  // Sin otra a la que pasar, se contrae igual y la activa se ve sola junto a la etiqueta.
  if (!next) return { ...state, clusters };
  return { ...state, clusters, groups: { ...state.groups, [pane]: { ...group, active: next } } };
}

/** Deshace el grupo del navegador: sus pestañas quedan sueltas, donde estaban. */
export function ungroup(state: TabGroups, clusterId: string): TabGroups {
  if (!state.clusters[clusterId]) return state;
  const clusterOf = Object.fromEntries(
    Object.entries(state.clusterOf).filter(([, c]) => c !== clusterId),
  );
  return { ...state, clusters: without(state.clusters, clusterId), clusterOf };
}

/** Saca las pestañas `members` del panel; si la activa era una de ellas, pasa a la vecina de fuera. */
function withoutTabs(group: TabGroup, members: Set<string>): TabGroup {
  const first = group.tabs.findIndex((id) => members.has(id));
  const tabs = group.tabs.filter((id) => !members.has(id));
  const active =
    group.active && members.has(group.active)
      ? (tabs[Math.min(Math.max(first, 0), tabs.length - 1)] ?? null)
      : group.active;
  return { tabs, active };
}

/**
 * Mueve el grupo del navegador entero (como al arrastrar su etiqueta) al panel `to`, antes de la
 * pestaña que hoy está en `index` (en la barra completa, contando las del propio grupo). Sigue
 * contraído si lo estaba; la pestaña que se veía del grupo es la que se ve en el panel de destino.
 */
export function moveCluster(
  state: TabGroups,
  clusterId: string,
  to: string,
  index: number,
): TabGroups {
  const members = clusterTabs(state, clusterId);
  const from = members[0] ? groupOf(state, members[0]) : null;
  const source = from ? state.groups[from] : undefined;
  const target = state.groups[to];
  if (!from || !source || !target) return state;
  const inCluster = new Set(members);
  // Dónde cae, contando solo las pestañas que no se mueven.
  const at = target.tabs.slice(0, Math.max(0, index)).filter((id) => !inCluster.has(id)).length;
  const groups = { ...state.groups };
  const shown = source.active && inCluster.has(source.active) ? source.active : members[0];
  if (from !== to) groups[from] = withoutTabs(source, inCluster);
  const rest = (groups[to] as TabGroup).tabs.filter((id) => !inCluster.has(id));
  const tabs = [...rest.slice(0, at), ...members, ...rest.slice(at)];
  const active = from === to ? target.active : (shown ?? null);
  groups[to] = { tabs, active };
  return tidy(prune({ ...state, groups, focus: to }));
}

/**
 * Lleva el grupo del navegador entero al borde `zone` del panel `target`: crea un panel nuevo a
 * ese lado con sus pestañas. `center` lo mueve al final de ese panel. No hace nada si ya hay 4
 * paneles o si el grupo es todo lo que tiene su panel y se suelta en él mismo.
 */
export function splitWithCluster(
  state: TabGroups,
  clusterId: string,
  target: string,
  zone: DropZone,
): TabGroups {
  const members = clusterTabs(state, clusterId);
  const from = members[0] ? groupOf(state, members[0]) : null;
  const source = from ? state.groups[from] : undefined;
  const targetGroup = state.groups[target];
  if (!from || !source || !targetGroup) return state;
  if (zone === "center") {
    return from === target ? state : moveCluster(state, clusterId, target, targetGroup.tabs.length);
  }
  if (leaves(state.layout).length >= MAX_PANES) return state;
  if (from === target && source.tabs.length === members.length) return state;
  const inCluster = new Set(members);
  const id = `g${state.seq}`;
  const groups = { ...state.groups };
  groups[from] = withoutTabs(source, inCluster);
  const shown = source.active && inCluster.has(source.active) ? source.active : members[0];
  groups[id] = { tabs: members, active: shown ?? null };
  const layout = dropOnPane(state.layout, target, id, zone);
  return tidy(prune({ ...state, groups, layout, focus: id, seq: state.seq + 1 }));
}
