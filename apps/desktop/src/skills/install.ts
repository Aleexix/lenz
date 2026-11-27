import {
  createEntry,
  fileModified,
  joinPath,
  readFile,
  trashEntry,
  userHome,
  writeFile,
} from "@/lib/ipc";
import type { Skill } from "./catalog";
import type { SkillFile } from "./remote";

/** Dónde se instala: para todos los proyectos (`~/.claude/skills`) o solo en uno. */
export type SkillScope = "user" | "project";

/**
 * - `absent`: no está.
 * - `installed`: la puso Lenz y es la versión del catálogo.
 * - `outdated`: la puso Lenz, pero el catálogo trae otra versión.
 * - `foreign`: hay una carpeta con ese nombre que no puso Lenz. No se toca.
 */
export type SkillStatus = "absent" | "installed" | "outdated" | "foreign";

/** Archivo que deja Lenz en la carpeta de la skill para reconocerla después. */
const MARKER = ".lenz-skill.json";

type Marker = { id: string; hash: string };

/** Carpeta base (la del usuario o la del proyecto) y la de skills de Claude Code dentro. */
export async function skillsRoot(scope: SkillScope, projectPath: string | null) {
  const base = scope === "user" ? await userHome() : projectPath;
  if (!base) return null;
  return { base, dir: await joinPath(base, ".claude", "skills") };
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await fileModified(path)) !== null;
  } catch {
    return false;
  }
}

/** Crea `base/a/b/…` por partes; las que ya existen se dejan como están. */
async function ensureDirs(base: string, parts: string[]): Promise<string> {
  let path = base;
  for (const part of parts) {
    path = await joinPath(path, part);
    if (!(await exists(path))) await createEntry(path, true);
  }
  return path;
}

async function readMarker(folder: string): Promise<Marker | null> {
  try {
    const file = await readFile(await joinPath(folder, MARKER));
    const data: unknown = JSON.parse(file.text ?? "");
    if (typeof data !== "object" || data === null) return null;
    const { id, hash } = data as Record<string, unknown>;
    return typeof id === "string" && typeof hash === "string" ? { id, hash } : null;
  } catch {
    return null;
  }
}

export async function skillStatus(skill: Skill, dir: string): Promise<SkillStatus> {
  const folder = await joinPath(dir, skill.id);
  if (!(await exists(folder))) return "absent";
  const marker = await readMarker(folder);
  if (!marker || marker.id !== skill.id) return "foreign";
  return marker.hash === skill.hash ? "installed" : "outdated";
}

/**
 * Instala la skill (o la actualiza: la versión anterior va a la papelera, así no quedan
 * archivos que ya no existen). Nunca pisa una skill que no puso Lenz.
 */
export async function installSkill(
  skill: Skill,
  files: SkillFile[],
  root: { base: string; dir: string },
) {
  const status = await skillStatus(skill, root.dir);
  if (status === "foreign") throw new Error(`${skill.id} no la instaló Lenz`);
  const folderPath = await joinPath(root.dir, skill.id);
  if (status !== "absent") await trashEntry(folderPath);

  const folder = await ensureDirs(root.base, [".claude", "skills", skill.id]);
  for (const file of files) {
    const parent = await ensureDirs(folder, file.path.slice(0, -1));
    const name = file.path[file.path.length - 1];
    if (!name) continue;
    await writeFile(await joinPath(parent, name), file.text, null);
  }
  const marker: Marker = { id: skill.id, hash: skill.hash };
  await writeFile(await joinPath(folder, MARKER), `${JSON.stringify(marker, null, 2)}\n`, null);
}

/** La manda a la papelera, solo si la puso Lenz. */
export async function uninstallSkill(skill: Skill, dir: string) {
  const status = await skillStatus(skill, dir);
  if (status !== "installed" && status !== "outdated") return;
  await trashEntry(await joinPath(dir, skill.id));
}
