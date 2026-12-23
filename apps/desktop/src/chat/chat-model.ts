import type { ChatEntry } from "@/lib/ipc";

/** Una herramienta que usó el agente, con su resultado cuando ya llegó. */
export type ToolCall = {
  id: string;
  name: string;
  /** JSON de entrada (recortado por el daemon). */
  input: string;
  result: { text: string; isError: boolean } | null;
};

export type AssistantPart =
  /** `fresh`: llegó mientras se miraba la conversación (se muestra escribiéndose). */
  | { kind: "text"; text: string; fresh?: boolean }
  | { kind: "thinking"; text: string }
  | { kind: "tool"; call: ToolCall };

/** Lo que se dibuja en el chat: un mensaje del usuario o una respuesta del agente. */
export type ChatItem =
  | { kind: "user"; key: string; text: string; images: number; time: string | null }
  | { kind: "assistant"; key: string; parts: AssistantPart[]; time: string | null }
  /** Lo que respondió un comando de Claude Code (`/context`, `/cost`…). */
  | { kind: "output"; key: string; text: string; error: boolean };

/**
 * Los mensajes del `.jsonl` como se ven en el chat. Las líneas seguidas del agente forman una
 * sola respuesta (Claude Code escribe un bloque por línea), y el resultado de cada herramienta
 * se une a la herramienta que lo pidió, aunque llegue en un mensaje aparte.
 */
export function buildItems(
  entries: readonly ChatEntry[],
  isFresh: (uuid: string) => boolean = () => false,
): ChatItem[] {
  const items: ChatItem[] = [];
  const calls = new Map<string, ToolCall>();
  for (const entry of entries) {
    if (entry.role === "user") {
      const texts: string[] = [];
      let images = 0;
      for (const block of entry.blocks) {
        if (block.type === "toolResult") {
          const call = calls.get(block.toolUseId);
          if (call) call.result = { text: block.text, isError: block.isError };
        } else if (block.type === "text") {
          const output = commandOutput(block.text);
          if (output) {
            items.push({ kind: "output", key: `${entry.uuid}-out${items.length}`, ...output });
            continue;
          }
          const text = userText(block.text);
          if (text) texts.push(text);
        } else if (block.type === "image") {
          images += 1;
        }
      }
      if (texts.length > 0 || images > 0) {
        items.push({
          kind: "user",
          key: entry.uuid || `u${items.length}`,
          text: texts.join("\n\n"),
          images,
          time: entry.time ?? null,
        });
      }
      continue;
    }
    const parts: AssistantPart[] = [];
    for (const block of entry.blocks) {
      if (block.type === "text") {
        parts.push({ kind: "text", text: block.text, fresh: isFresh(entry.uuid) });
      } else if (block.type === "thinking") parts.push({ kind: "thinking", text: block.text });
      else if (block.type === "toolUse") {
        const call: ToolCall = { id: block.id, name: block.name, input: block.input, result: null };
        calls.set(block.id, call);
        parts.push({ kind: "tool", call });
      }
    }
    if (parts.length === 0) continue;
    const last = items[items.length - 1];
    if (last?.kind === "assistant") last.parts.push(...parts);
    else {
      items.push({
        kind: "assistant",
        key: entry.uuid || `a${items.length}`,
        parts,
        time: entry.time ?? null,
      });
    }
  }
  return items;
}

/**
 * Lo que se muestra de un mensaje del usuario. Los comandos (`/model`) llegan envueltos en
 * etiquetas: se muestra el comando. La salida de un comando local y sus avisos no se muestran.
 */
export function userText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/^<(local-command-stdout|local-command-caveat|local-command-stderr)>/.test(trimmed)) {
    return null;
  }
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(trimmed)?.[1]?.trim();
  if (name) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(trimmed)?.[1]?.trim();
    return args ? `${name} ${args}` : name;
  }
  return trimmed;
}

/** Secuencias de color de la terminal (la salida de los comandos las trae). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: son justamente esos caracteres.
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

/** La salida de un comando local de Claude Code, o `null` si el texto no es eso (o está vacía). */
export function commandOutput(text: string): { text: string; error: boolean } | null {
  const match = /^\s*<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-\1>\s*$/.exec(text);
  if (!match) return null;
  const body = (match[2] ?? "").replace(ANSI, "").trim();
  return body ? { text: body, error: match[1] === "stderr" } : null;
}

/** Para comparar lo enviado con lo que guardó Claude (espacios aparte). */
export const normalizeText = (text: string) => text.replace(/\s+/g, " ").trim();

/** Los textos que escribió el usuario en estos mensajes, normalizados. */
export const typedTexts = (entries: readonly ChatEntry[]): string[] =>
  entries
    .filter((e) => e.role === "user")
    .flatMap((e) => e.blocks)
    .flatMap((b) => (b.type === "text" ? [userText(b.text)] : []))
    .filter((t): t is string => !!t)
    .map(normalizeText);

/** Lo principal de la entrada de una herramienta, en una línea: el comando, el archivo… */
export function toolSummary(name: string, input: string): string {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    return oneLine(input);
  }
  if (typeof data !== "object" || data === null) return "";
  const record = data as Record<string, unknown>;
  const keys = ["command", "file_path", "path", "pattern", "url", "query", "description", "prompt"];
  const pick = keys.map((k) => record[k]).find((v) => typeof v === "string" && v.trim());
  const value =
    pick ?? Object.values(record).find((v): v is string => typeof v === "string" && !!v.trim());
  return typeof value === "string" ? oneLine(name === "Bash" ? value : shortPath(value)) : "";
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 160);

/** De una ruta larga, lo último (carpeta y archivo). */
const shortPath = (value: string) => {
  if (!/[\\/]/.test(value) || /\s/.test(value)) return value;
  const parts = value.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : value;
};

/** Lo que se dibuja de una respuesta: las herramientas seguidas van juntas en un bloque. */
export type AssistantBlock =
  | { kind: "text"; text: string; fresh?: boolean }
  | { kind: "thinking"; text: string }
  | { kind: "tools"; calls: ToolCall[] };

/** Junta las herramientas seguidas de una respuesta (se leen como "hizo esto y esto"). */
export function groupParts(parts: readonly AssistantPart[]): AssistantBlock[] {
  const out: AssistantBlock[] = [];
  for (const part of parts) {
    if (part.kind !== "tool") {
      out.push(part);
      continue;
    }
    const last = out[out.length - 1];
    if (last?.kind === "tools") last.calls.push(part.call);
    else out.push({ kind: "tools", calls: [part.call] });
  }
  return out;
}

/** Los nombres distintos de un grupo de herramientas, en orden: `Read, Bash, Edit`. */
export const toolNames = (calls: readonly ToolCall[]): string[] => [
  ...new Set(calls.map((c) => c.name)),
];

/** Nombre corto de un modelo de Claude: `claude-opus-5-5` → `Opus 5.5`. Si no lo reconoce, el id. */
export function modelLabel(id: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[.*\])?$/.exec(id);
  if (!match) return id;
  const family = match[1] ?? "";
  const name = `${family.charAt(0).toUpperCase()}${family.slice(1)}`;
  return match[3] ? `${name} ${match[2]}.${match[3]}` : `${name} ${match[2]}`;
}

/** Tokens en corto: 850 → `850`, 45_300 → `45k`, 1_200_000 → `1.2M`. */
export function shortTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** Una pregunta de `AskUserQuestion` con sus opciones, si la entrada trae exactamente una. */
export function singleQuestion(input: string): { question: string; options: string[] } | null {
  try {
    const value: unknown = JSON.parse(input);
    if (typeof value !== "object" || value === null) return null;
    const questions = (value as { questions?: unknown }).questions;
    if (!Array.isArray(questions) || questions.length !== 1) return null;
    const q = questions[0] as { question?: unknown; options?: unknown; multiSelect?: unknown };
    if (typeof q.question !== "string" || !Array.isArray(q.options) || q.multiSelect === true) {
      return null;
    }
    const options = q.options
      .map((o) => (typeof o === "object" && o !== null ? (o as { label?: unknown }).label : null))
      .filter((l): l is string => typeof l === "string");
    return options.length > 0 ? { question: q.question, options } : null;
  } catch {
    return null;
  }
}

/** La herramienta de la última respuesta que todavía espera su resultado (la que pide permiso). */
export function waitingCall(items: readonly ChatItem[]): ToolCall | null {
  const last = items[items.length - 1];
  if (last?.kind !== "assistant") return null;
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const part = last.parts[i];
    if (part?.kind === "tool" && !part.call.result) return part.call;
  }
  return null;
}

/** Qué está haciendo el agente, para el indicador de abajo del chat. */
export type ActivityKind =
  | "think"
  | "run"
  | "read"
  | "edit"
  | "search"
  | "web"
  | "skill"
  | "agent"
  | "plan"
  | "tool";

/** La actividad de una herramienta: de qué tipo es y sobre qué (comando, archivo, skill…). */
export function toolActivity(name: string, input: string): { kind: ActivityKind; detail: string } {
  const summary = toolSummary(name, input);
  switch (name) {
    case "Bash":
    case "PowerShell":
      return { kind: "run", detail: summary };
    case "Read":
      return { kind: "read", detail: summary };
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
      return { kind: "edit", detail: summary };
    case "Grep":
    case "Glob":
      return { kind: "search", detail: summary };
    case "WebFetch":
    case "WebSearch":
      return { kind: "web", detail: summary };
    case "Skill": {
      let skill = summary;
      try {
        const data = JSON.parse(input) as { skill?: unknown; command?: unknown };
        const value = data.skill ?? data.command;
        if (typeof value === "string") skill = value;
      } catch {
        // Se queda con el resumen.
      }
      return { kind: "skill", detail: skill };
    }
    case "Task":
    case "Agent":
      return { kind: "agent", detail: summary };
    case "TodoWrite":
    case "TaskCreate":
    case "TaskUpdate":
      return { kind: "plan", detail: "" };
    default:
      return { kind: "tool", detail: name.replace(/^mcp__/, "").replace(/__/g, " · ") };
  }
}
