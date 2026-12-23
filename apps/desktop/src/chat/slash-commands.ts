/**
 * Comandos de Claude Code (`/compact`, `/model`…) para la caja del chat: los de Claude que
 * funcionan escritos (los que abren un menú propio se usan en la terminal) y los del usuario
 * (`.claude/commands/*.md` y skills, del proyecto y de la cuenta).
 */
import { hasBackend, joinPath, listDir, readFile } from "@/lib/ipc";

export type SlashCommand = {
  /** Sin la barra: `compact`, `frontend:review`… */
  name: string;
  /** Lo que hace (de Claude: se traduce; del usuario: su `description`). */
  description: string;
  /** Pide algo después del nombre (`/model opus`). */
  takesArgs?: boolean;
  source: "claude" | "project" | "user" | "skill";
};

/**
 * Los de Claude Code que responden en la conversación sin abrir un menú. La descripción sale de
 * `t.chat.commands[name]`.
 */
export const CLAUDE_COMMANDS: readonly { name: string; takesArgs?: boolean }[] = [
  { name: "compact", takesArgs: true },
  { name: "clear" },
  { name: "context" },
  { name: "cost" },
  { name: "model", takesArgs: true },
  { name: "init" },
  { name: "review", takesArgs: true },
  { name: "security-review" },
  { name: "pr-comments" },
  { name: "add-dir", takesArgs: true },
  { name: "release-notes" },
];

/** El texto es un comando a medio escribir (`/`, `/com`): se muestra la lista. */
export const slashQuery = (draft: string): string | null => {
  const match = /^\/([\w:.-]*)$/.exec(draft);
  return match ? (match[1] ?? "").toLowerCase() : null;
};

/** Los que coinciden con lo escrito: primero los que empiezan así, después los que lo contienen. */
export function filterCommands(
  commands: readonly SlashCommand[],
  query: string,
  max = 8,
): SlashCommand[] {
  const q = query.toLowerCase();
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q));
  const contains = commands.filter(
    (c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q),
  );
  return [...starts, ...contains].slice(0, max);
}

/** Lo que va en el frontmatter (`---`) de un `.md`: `name` y `description`. */
export function frontmatter(text: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const field = (key: string) => {
    const value = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(match[1] ?? "")?.[1]?.trim();
    return value?.replace(/^["']|["']$/g, "") || undefined;
  };
  return { name: field("name"), description: field("description") };
}

/** La primera línea con texto de un `.md` sin frontmatter (para describir un comando). */
const firstLine = (text: string) =>
  text
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find(Boolean) ?? "";

const clip = (text: string, max = 110) => (text.length > max ? `${text.slice(0, max)}…` : text);

async function readText(path: string): Promise<string> {
  try {
    return (await readFile(path)).text ?? "";
  } catch {
    return "";
  }
}

async function list(dir: string) {
  try {
    return await listDir(dir);
  } catch {
    return [];
  }
}

/** Los `.md` de una carpeta de comandos (con una subcarpeta: `carpeta:nombre`). */
async function commandsIn(dir: string, source: SlashCommand["source"]): Promise<SlashCommand[]> {
  const out: SlashCommand[] = [];
  for (const entry of await list(dir)) {
    const path = await joinPath(dir, entry.name);
    if (entry.isDir) {
      for (const inner of await list(path)) {
        if (inner.isDir || !inner.name.endsWith(".md")) continue;
        const text = await readText(await joinPath(path, inner.name));
        out.push({
          name: `${entry.name}:${inner.name.slice(0, -3)}`,
          description: clip(frontmatter(text).description ?? firstLine(text)),
          source,
        });
      }
    } else if (entry.name.endsWith(".md")) {
      const text = await readText(path);
      out.push({
        name: entry.name.slice(0, -3),
        description: clip(frontmatter(text).description ?? firstLine(text)),
        source,
      });
    }
  }
  return out;
}

/** Las skills de una carpeta (`<nombre>/SKILL.md`). */
async function skillsIn(dir: string): Promise<SlashCommand[]> {
  const out: SlashCommand[] = [];
  for (const entry of await list(dir)) {
    if (!entry.isDir) continue;
    const text = await readText(await joinPath(dir, entry.name, "SKILL.md"));
    if (!text) continue;
    const meta = frontmatter(text);
    out.push({
      name: meta.name ?? entry.name,
      description: clip(meta.description ?? firstLine(text)),
      source: "skill",
    });
  }
  return out;
}

/**
 * Los comandos del usuario: los del proyecto (`<cwd>/.claude`) y los de la cuenta de Claude
 * Code (`account`, p. ej. `~/.claude-trabajo`). Si un nombre se repite, gana el del proyecto.
 */
export async function loadUserCommands(
  cwd: string,
  account: string | null,
): Promise<SlashCommand[]> {
  if (!hasBackend()) return [];
  const project = await joinPath(cwd, ".claude");
  const lists = await Promise.all([
    joinPath(project, "commands").then((d) => commandsIn(d, "project")),
    joinPath(project, "skills").then(skillsIn),
    account ? joinPath(account, "commands").then((d) => commandsIn(d, "user")) : [],
    account ? joinPath(account, "skills").then(skillsIn) : [],
  ]);
  const seen = new Set<string>();
  return lists.flat().filter((c) => {
    if (seen.has(c.name)) return false;
    seen.add(c.name);
    return true;
  });
}
