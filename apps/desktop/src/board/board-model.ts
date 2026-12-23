import { taskState } from "@/canvas/panels/task-list";
import { PRIORITY } from "@/canvas/task-meta";
import type { TaskNodeData, TaskPriority } from "@/canvas/types";
import { type BoardColumn, doneColumnIds } from "@/settings/persistence";

/**
 * Lo que la vista Tablero hace con las tareas del lienzo, sin React: en qué columna va cada una,
 * los filtros y el prompt para que un agente trabaje en ella.
 */

export type BoardCard = { id: string; data: TaskNodeData };

export type BoardFilter = { query: string; priority: TaskPriority | null; tag: string | null };

export const NO_FILTER: BoardFilter = { query: "", priority: null, tag: null };

/**
 * Columna de una tarea. Si su columna ya no existe (se borró), va a la primera. Sin columna, va
 * según sus subtareas a `todo`, `doing` o `done` si esas columnas existen.
 */
export function columnOf(data: TaskNodeData, columns: readonly BoardColumn[]): string {
  // Lo que no tiene columna va a la primera de trabajo: Lab es solo para lo que se manda ahí.
  const first = (columns.find((c) => c.icon !== "lab") ?? columns[0])?.id ?? "todo";
  if (data.status) return columns.some((c) => c.id === data.status) ? data.status : first;
  const done = doneColumnIds(columns);
  const state = taskState(data, done);
  if (state === "done") return done[0] ?? first;
  return columns.some((c) => c.id === state) ? state : first;
}

export function matches(card: BoardCard, filter: BoardFilter): boolean {
  if (filter.priority && card.data.priority !== filter.priority) return false;
  if (filter.tag && !card.data.tags.includes(filter.tag)) return false;
  const query = filter.query.trim().toLowerCase();
  if (!query) return true;
  const { code, title, description, tags } = card.data;
  return [code, title, description, ...tags].some((s) => s.toLowerCase().includes(query));
}

/** Las tareas que pasan el filtro, repartidas por columna: la más prioritaria arriba. */
export function groupByColumn(
  cards: readonly BoardCard[],
  columns: readonly BoardColumn[],
  filter: BoardFilter = NO_FILTER,
): Record<string, BoardCard[]> {
  const groups: Record<string, BoardCard[]> = Object.fromEntries(columns.map((c) => [c.id, []]));
  for (const card of cards) {
    if (!matches(card, filter)) continue;
    groups[columnOf(card.data, columns)]?.push(card);
  }
  for (const list of Object.values(groups)) {
    list.sort(
      (a, b) =>
        PRIORITY[b.data.priority].level - PRIORITY[a.data.priority].level ||
        a.data.code.localeCompare(b.data.code, undefined, { numeric: true }),
    );
  }
  return groups;
}

/** Un carril del tablero: un perfil de agente, o `""` para las tareas sin agente. */
export type BoardLane = { id: string; provider: string | null };

export const NO_AGENT = "";

/**
 * Carril de una tarea: el agente que se le asignó en el tablero; si no tiene, el de la terminal
 * conectada a ella (`linked`, el agente que informan sus hooks: `claude`, `codex`…); si no,
 * sin agente.
 */
export function laneOf(
  data: TaskNodeData,
  linked: string | null,
  lanes: readonly BoardLane[],
): string {
  if (data.agent !== undefined && lanes.some((l) => l.id === data.agent)) return data.agent;
  if (linked) {
    const lane = lanes.find((l) => l.provider === linked);
    if (lane) return lane.id;
  }
  return NO_AGENT;
}

/** Días que una tarea terminada se sigue viendo en Hecho; después queda archivada. */
export const DONE_VISIBLE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Terminada hace más de `DONE_VISIBLE_DAYS` (sin fecha, todavía no: se le pone al verla). */
export function isArchived(data: TaskNodeData, now = Date.now()): boolean {
  return data.doneAt !== undefined && now - data.doneAt > DONE_VISIBLE_DAYS * DAY_MS;
}

/** Id para una columna nueva, distinto de los que hay. */
export function newColumnId(columns: readonly BoardColumn[], now = Date.now()): string {
  let id = `col-${now.toString(36)}`;
  while (columns.some((c) => c.id === id)) id += "x";
  return id;
}

/**
 * El prompt va como argumento del agente (`claude "<prompt>"`): en una sola línea y sin los
 * caracteres que la shell de Windows interpreta al lanzar un `.cmd` (`& | < > ^ % "`).
 */
export function cleanPrompt(text: string): string {
  return text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["&|<>^%`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
}

export type PromptTexts = {
  task: (code: string, title: string) => string;
  steps: (list: string) => string;
  /** Lo que va al final: qué se espera del agente (p. ej. «no cambies nada»). */
  close?: string;
};

/** Lo que se le pide al agente: la tarea, su detalle y las subtareas que faltan. */
export function taskPrompt(data: TaskNodeData, m: PromptTexts): string {
  const pending = data.items.filter((i) => !i.done && i.text.trim()).map((i) => i.text.trim());
  const parts = [
    m.task(data.code, data.title),
    data.description.trim(),
    pending.length > 0 ? m.steps(pending.join("; ")) : "",
    m.close ?? "",
  ];
  return cleanPrompt(parts.filter(Boolean).join(" "));
}

/**
 * Qué se le pide al agente al pasarle una tarea: que la haga, que solo la revise (sin cambiar
 * nada), que proponga un plan y espere la aprobación, o lo que se escriba (sin plantilla).
 */
export type WorkMode = "do" | "review" | "plan" | "custom";

export const WORK_MODES: readonly WorkMode[] = ["do", "review", "plan", "custom"];

/** Modos en que el agente no edita nada. */
const readOnly = (mode: WorkMode) => mode === "review" || mode === "plan";

/** Modelos de Claude Code por alias (`claude --model opus`); `""` = el que tenga configurado. */
/**
 * Modelos de Claude Code para `--model` / `/model`: el configurado (`""`) y cada versión. Los
 * ids se nombran con `modelLabel` (`claude-opus-5-6` → `Opus 5.6`).
 */
export const CLAUDE_MODELS = [
  "",
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-sonnet-5-6",
  "claude-haiku-5-5",
  "claude-fable-5-2",
] as const;

/**
 * Los modelos de `CLAUDE_MODELS` por familia (`opus`, `sonnet`…): así el selector muestra
 * "Opus ›" y, al lado, sus versiones.
 */
export function claudeFamilies(): { family: string; models: string[] }[] {
  const out: { family: string; models: string[] }[] = [];
  for (const id of CLAUDE_MODELS) {
    if (!id) continue;
    const family = id.startsWith("claude-") ? (id.split("-")[1] ?? id) : id;
    const group = out.find((g) => g.family === family);
    if (group) group.models.push(id);
    else out.push({ family, models: [id] });
  }
  return out;
}

/** Cómo se elige el modelo de cada agente: de una lista, escrito a mano o no se puede. */
export function modelChoice(provider: string): "list" | "text" | null {
  if (provider === "claude") return "list";
  if (provider === "codex") return "text";
  return null;
}

/**
 * Argumentos para lanzar el agente con el modelo y el modo elegidos, antes del mensaje. Claude
 * Code en revisión o plan arranca en modo plan (no edita); Codex, con la sandbox de solo lectura.
 */
export function workArgs(provider: string, model: string, mode: WorkMode): string[] {
  const name = model.trim().replace(/[^\w.:/-]/g, "");
  const args: string[] = [];
  if (provider === "claude") {
    if (name) args.push("--model", name);
    if (readOnly(mode)) args.push("--permission-mode", "plan");
  } else if (provider === "codex") {
    if (name) args.push("-m", name);
    if (readOnly(mode)) args.push("--sandbox", "read-only");
  }
  return args;
}

/** Una cuenta de Claude Code: su carpeta normalizada (`id`) y su nombre (`null` en `~/.claude`). */
export type ClaudeAccount = { id: string; name: string | null };

const CONFIG_DIR = "CLAUDE_CONFIG_DIR";

/** Carpeta comparable con el `id` de una cuenta: barras `/`, sin barra final, en minúsculas. */
const sameDir = (a: string, b: string) => {
  const norm = (dir: string) => dir.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
};

/**
 * La cuenta con la que se lanzaría el perfil tal como está: la de su `CLAUDE_CONFIG_DIR` o, sin
 * ella, la de siempre (`~/.claude`, la que no tiene nombre).
 */
export function profileAccount<T extends ClaudeAccount>(
  env: readonly (readonly [string, string])[],
  accounts: readonly T[],
): T | undefined {
  const dir = env.find(([key]) => key === CONFIG_DIR)?.[1].trim();
  if (dir) return accounts.find((a) => sameDir(a.id, dir));
  return accounts.find((a) => a.name === null) ?? accounts[0];
}

/**
 * Variables para lanzar Claude Code con `account`: sin el `CLAUDE_CONFIG_DIR` del perfil y, si
 * no es la cuenta de siempre, con el de su carpeta.
 */
export function accountEnv(
  env: readonly [string, string][],
  account: ClaudeAccount | undefined,
): [string, string][] {
  if (!account) return [...env];
  const rest = env.filter(([key]) => key !== CONFIG_DIR);
  return account.name === null ? rest : [...rest, [CONFIG_DIR, account.id]];
}
