/**
 * Formato de la vista Terminal guardada en el daemon, uno por proyecto (tabla `workspace`, ver
 * `docs/adr/0006-vista-terminal-en-sqlite.md`): los paneles, el orden de las pestañas y los grupos
 * del navegador. Las pestañas son ids de sesiones del daemon; al volver, las que ya no existen se
 * descartan con `syncSessions`.
 */
import { leaves, type PaneNode } from "./pane-layout";
import { TAB_COLORS, type TabCluster, type TabGroup, type TabGroups } from "./tab-groups";

const VERSION = 1;

type SavedWorkspace = TabGroups & { version: typeof VERSION };

export function serializeWorkspace(state: TabGroups): string {
  const saved: SavedWorkspace = {
    version: VERSION,
    groups: state.groups,
    clusters: state.clusters,
    clusterOf: state.clusterOf,
    layout: state.layout,
    focus: state.focus,
    seq: state.seq,
  };
  return JSON.stringify(saved);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isString = (v: unknown): v is string => typeof v === "string";

function parseLayout(v: unknown): PaneNode | null {
  if (!isRecord(v)) return null;
  if (v.kind === "leaf") return isString(v.id) ? { kind: "leaf", id: v.id } : null;
  if (v.kind !== "split" || (v.dir !== "row" && v.dir !== "col")) return null;
  const { ratio } = v;
  if (typeof ratio !== "number" || !(ratio > 0 && ratio < 1)) return null;
  const a = parseLayout(v.a);
  const b = parseLayout(v.b);
  return a && b ? { kind: "split", dir: v.dir, ratio, a, b } : null;
}

function parseGroup(v: unknown): TabGroup | null {
  if (!isRecord(v) || !Array.isArray(v.tabs) || !v.tabs.every(isString)) return null;
  const tabs = v.tabs;
  const active = isString(v.active) && tabs.includes(v.active) ? v.active : (tabs[0] ?? null);
  return { tabs, active };
}

function parseCluster(v: unknown): TabCluster | null {
  if (!isRecord(v) || !isString(v.name)) return null;
  const color = TAB_COLORS.find((c) => c === v.color);
  return color ? { name: v.name, color, collapsed: v.collapsed === true } : null;
}

/** Número del id (`g3`, `c7` → 3, 7), para que `seq` no repita uno que ya existe. */
const idNumber = (id: string) => Number(id.slice(1)) || 0;

/**
 * Lee lo guardado. Devuelve `null` si no es un documento válido (otra versión, roto o a medias):
 * entonces la vista empieza de cero en vez de quedar en un estado imposible.
 */
export function parseWorkspace(json: string): TabGroups | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.version !== VERSION || !isRecord(raw.groups)) return null;
  const layout = parseLayout(raw.layout);
  if (!layout) return null;

  // Cada panel del árbol tiene su grupo, una sola vez, y no sobra ninguno.
  const panes = leaves(layout);
  if (new Set(panes).size !== panes.length) return null;
  if (Object.keys(raw.groups).length !== panes.length) return null;
  const groups: Record<string, TabGroup> = {};
  const seen = new Set<string>();
  for (const id of panes) {
    const group = parseGroup(raw.groups[id]);
    if (!group) return null;
    // Una sesión solo puede estar en un panel.
    if (group.tabs.some((t) => seen.has(t))) return null;
    for (const t of group.tabs) seen.add(t);
    groups[id] = group;
  }

  const clusters: Record<string, TabCluster> = {};
  for (const [id, v] of Object.entries(isRecord(raw.clusters) ? raw.clusters : {})) {
    const cluster = parseCluster(v);
    if (cluster) clusters[id] = cluster;
  }
  const clusterOf: Record<string, string> = {};
  for (const [id, cid] of Object.entries(isRecord(raw.clusterOf) ? raw.clusterOf : {})) {
    if (isString(cid) && clusters[cid] && seen.has(id)) clusterOf[id] = cid;
  }

  const focus = isString(raw.focus) && groups[raw.focus] ? raw.focus : (panes[0] as string);
  const used = [...panes, ...Object.keys(clusters)].map(idNumber);
  const seq = Math.max(typeof raw.seq === "number" ? raw.seq : 0, ...used.map((n) => n + 1));
  return { groups, clusters, clusterOf, layout, focus, seq };
}
