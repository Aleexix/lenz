import { parseIndex, type Skill, type SkillFileRef } from "./catalog";

/**
 * Descarga del catálogo desde GitHub (repo público Aleexix/SKILLS-Lenz).
 *
 * Primero se pregunta el último commit de `main` y después se descarga todo de ese commit: así
 * `index.json` y los archivos de cada skill siempre coinciden, aunque el CDN de GitHub guarde una
 * copia vieja de `main`. Cada archivo se verifica contra su SHA-256 del índice.
 */
const REPO = "Aleexix/SKILLS-Lenz";
const BRANCH = "main";
const CACHE_KEY = "lenz.skills.catalog";

export type Catalog = {
  /** Commit del que salió el catálogo (de ahí se descargan los archivos). */
  commit: string;
  /** Milisegundos Unix de la descarga. */
  fetchedAt: number;
  skills: Skill[];
};

export type SkillFile = { path: string[]; text: string };

/** La skill descargada no coincide con su huella del índice: no se instala. */
export class IntegrityError extends Error {}

const rawUrl = (commit: string, path: string[]) =>
  `https://raw.githubusercontent.com/${REPO}/${commit}/${path.map(encodeURIComponent).join("/")}`;

async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, { cache: "no-store", ...init });
  if (!response.ok) throw new Error(`${response.status} al descargar ${url}`);
  return response;
}

async function latestCommit(): Promise<string> {
  const response = await fetchOk(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`, {
    headers: { Accept: "application/vnd.github.sha" },
  });
  const sha = (await response.text()).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("respuesta inesperada de GitHub");
  return sha;
}

/** Descarga el catálogo más reciente y lo guarda como última copia conocida. */
export async function fetchCatalog(): Promise<Catalog> {
  const commit = await latestCommit();
  const response = await fetchOk(rawUrl(commit, ["index.json"]));
  const catalog: Catalog = {
    commit,
    fetchedAt: Date.now(),
    skills: parseIndex(await response.json()),
  };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // Sin almacenamiento solo se pierde la copia para cuando no haya internet.
  }
  return catalog;
}

/** La última copia descargada (sirve sin internet), o `null`. Se vuelve a validar. */
export function cachedCatalog(): Catalog | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<Catalog>;
    if (typeof data.commit !== "string" || !/^[0-9a-f]{40}$/.test(data.commit)) return null;
    return {
      commit: data.commit,
      fetchedAt: typeof data.fetchedAt === "number" ? data.fetchedAt : 0,
      skills: parseIndex({ version: 1, skills: data.skills }),
    };
  } catch {
    return null;
  }
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function downloadFile(commit: string, skill: Skill, file: SkillFileRef): Promise<SkillFile> {
  const response = await fetchOk(rawUrl(commit, ["skills", skill.id, ...file.path]));
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== file.size || (await sha256Hex(bytes)) !== file.sha256) {
    throw new IntegrityError(`${skill.id}/${file.path.join("/")} no coincide con el catálogo`);
  }
  return { path: file.path, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
}

/** Descarga y verifica todos los archivos de la skill. */
export function downloadSkill(commit: string, skill: Skill): Promise<SkillFile[]> {
  return Promise.all(skill.files.map((file) => downloadFile(commit, skill, file)));
}

/** Solo el `SKILL.md`, para mostrarlo antes de instalar. */
export async function downloadSkillMd(commit: string, skill: Skill): Promise<string> {
  const file = skill.files.find((f) => f.path.length === 1 && f.path[0] === "SKILL.md");
  if (!file) throw new IntegrityError(`${skill.id} no tiene SKILL.md`);
  return (await downloadFile(commit, skill, file)).text;
}
