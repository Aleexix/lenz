/**
 * Catálogo de skills de Claude Code: el `index.json` del repo SKILLS-Lenz (lo arma su script
 * `scripts/build-index.mjs`). Aquí solo se valida; la descarga está en `remote.ts`.
 *
 * Lo que llega de internet no es de fiar: se descarta toda skill con un nombre o una ruta que
 * pudiera escribir fuera de su carpeta, o que pase los límites de tamaño.
 */

/** Categorías del catálogo (el texto visible está en i18n: `settings.skills.categories`). */
export const SKILL_CATEGORIES = [
  "git",
  "code",
  "testing",
  "docs",
  "design",
  "productivity",
  "other",
] as const;

export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export type SkillFileRef = {
  /** Ruta relativa a la carpeta de la skill, en partes (sin separadores escritos a mano). */
  path: string[];
  size: number;
  sha256: string;
};

export type Skill = {
  /** Nombre de la carpeta, que es también el nombre de la skill para Claude Code. */
  id: string;
  name: string;
  description: string;
  category: SkillCategory;
  license: string | null;
  /** De dónde se sacó (URL), si se indicó. */
  source: string | null;
  /** Huella de la versión: si cambia, la instalada está desactualizada. */
  hash: string;
  files: SkillFileRef[];
};

/** Los mismos límites que valida el repo. */
export const SKILL_LIMITS = { file: 256 * 1024, skill: 1024 * 1024, files: 50 } as const;

const VALID_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const VALID_PART = /^(?!\.\.?$)[A-Za-z0-9._ -]{1,100}$/;
const SHA256 = /^[0-9a-f]{64}$/;

const isCategory = (value: unknown): value is SkillCategory =>
  (SKILL_CATEGORIES as readonly unknown[]).includes(value);

const text = (value: unknown, max = 2000): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

function parseFile(value: unknown): SkillFileRef | null {
  if (typeof value !== "object" || value === null) return null;
  const { path, size, sha256 } = value as Record<string, unknown>;
  if (typeof path !== "string" || typeof sha256 !== "string" || !SHA256.test(sha256)) return null;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 0) return null;
  if (size > SKILL_LIMITS.file) return null;
  const parts = path.split("/");
  if (!parts.every((p) => VALID_PART.test(p))) return null;
  return { path: parts, size, sha256 };
}

function parseSkill(value: unknown): Skill | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === "string" ? raw.id : "";
  const hash = typeof raw.hash === "string" ? raw.hash : "";
  if (!VALID_ID.test(id) || !SHA256.test(hash) || !Array.isArray(raw.files)) return null;
  if (raw.files.length === 0 || raw.files.length > SKILL_LIMITS.files) return null;

  const files: SkillFileRef[] = [];
  for (const entry of raw.files) {
    const file = parseFile(entry);
    if (!file) return null; // Un archivo raro descarta la skill entera.
    files.push(file);
  }
  if (files.reduce((sum, f) => sum + f.size, 0) > SKILL_LIMITS.skill) return null;
  if (!files.some((f) => f.path.length === 1 && f.path[0] === "SKILL.md")) return null;
  const paths = files.map((f) => f.path.join("/").toLowerCase());
  if (new Set(paths).size !== paths.length) return null; // Windows y macOS no distinguen mayúsculas.

  const source = text(raw.source, 500);
  return {
    id,
    name: text(raw.name, 64) ?? id,
    description: text(raw.description) ?? "",
    category: isCategory(raw.category) ? raw.category : "other",
    license: text(raw.license, 64),
    source: source && /^https:\/\//.test(source) ? source : null,
    hash,
    files,
  };
}

/** Valida un `index.json` (versión 1). Las skills que no cumplen se dejan fuera. */
export function parseIndex(value: unknown): Skill[] {
  if (typeof value !== "object" || value === null) throw new Error("index.json no es un objeto");
  const { version, skills } = value as Record<string, unknown>;
  if (version !== 1 || !Array.isArray(skills))
    throw new Error("versión de index.json no soportada");
  const seen = new Set<string>();
  const out: Skill[] = [];
  for (const entry of skills) {
    const skill = parseSkill(entry);
    if (!skill || seen.has(skill.id)) continue;
    seen.add(skill.id);
    out.push(skill);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
