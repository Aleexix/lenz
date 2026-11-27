import { type ReactNode, useCallback, useEffect, useId, useMemo, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { hasBackend } from "@/lib/ipc";
import { SKILL_CATEGORIES, type Skill, type SkillCategory } from "@/skills/catalog";
import {
  installSkill,
  type SkillScope,
  type SkillStatus,
  skillStatus,
  skillsRoot,
  uninstallSkill,
} from "@/skills/install";
import {
  type Catalog,
  cachedCatalog,
  downloadSkill,
  downloadSkillMd,
  fetchCatalog,
  IntegrityError,
} from "@/skills/remote";
import { useSettingsStore } from "@/stores/settings-store";
import { fieldClass, SectionHeader, Segmented } from "../SettingsControls";

const primaryClass =
  "cursor-pointer rounded-md border border-transparent bg-electric-600 px-2.5 py-1 font-medium text-caption text-white transition-colors hover:bg-electric-400 disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-400 motion-reduce:transition-none";
const ghostClass =
  "cursor-pointer rounded-md border border-navy-800 bg-transparent px-2.5 py-1 text-caption text-ice/85 transition-colors hover:border-ice/25 hover:text-ice disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none";
const linkClass =
  "cursor-pointer border-0 bg-transparent p-0 text-caption text-electric-400 hover:underline disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-electric-400";

const SCOPES: SkillScope[] = ["user", "project"];

/** Color de la etiqueta de cada categoría (tokens del tema, así sigue al modo claro/oscuro). */
const CATEGORY_TONE: Record<SkillCategory, string> = {
  git: "text-warn",
  code: "text-electric-400",
  testing: "text-ok",
  docs: "text-ice/80",
  design: "text-err",
  productivity: "text-ok",
  other: "text-ice/60",
};

type Root = { base: string; dir: string };
type Notice = { ok: boolean; text: string };
type Action = "install" | "remove";
type StatusFilter = "all" | "installed" | "available";

const key = (scope: SkillScope, id: string) => `${scope}:${id}`;
const isInstalled = (st: SkillStatus | undefined) => st === "installed" || st === "outdated";

/** Skills: el catálogo del repo SKILLS-Lenz, para instalar en Claude Code. */
export function SkillsSection() {
  const t = useT();
  const s = t.settings.skills;
  const backend = hasBackend();
  const project = useSettingsStore(
    (st) => st.settings.projects.find((p) => p.id === st.settings.activeProject) ?? null,
  );
  const projectPath = project?.path ?? null;
  const [roots, setRoots] = useState<Record<SkillScope, Root | null>>({
    user: null,
    project: null,
  });
  const [statuses, setStatuses] = useState<Record<string, SkillStatus>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SkillCategory | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // Una sola fila abierta a la vez, para que la lista siga corta.
  const [openId, setOpenId] = useState<string | null>(null);
  const [choosingId, setChoosingId] = useState<string | null>(null);
  // La última copia descargada se muestra al instante; al abrir la sección se busca una nueva.
  const [catalog, setCatalog] = useState<Catalog | null>(cachedCatalog);
  const [fetching, setFetching] = useState(false);
  const [fetchFailed, setFetchFailed] = useState(false);
  const skills = catalog?.skills ?? [];

  const update = useCallback(async () => {
    setFetching(true);
    setFetchFailed(false);
    try {
      setCatalog(await fetchCatalog());
    } catch (error) {
      console.warn("skills catalog", error);
      setFetchFailed(true);
    }
    setFetching(false);
  }, []);

  useEffect(() => {
    if (backend) void update();
  }, [backend, update]);

  useEffect(() => {
    if (!backend) return;
    let active = true;
    void Promise.all([skillsRoot("user", null), skillsRoot("project", projectPath)])
      .then(([user, proj]) => active && setRoots({ user, project: proj }))
      .catch(() => active && setRoots({ user: null, project: null }));
    return () => {
      active = false;
    };
  }, [backend, projectPath]);

  const refresh = useCallback(async () => {
    const next: Record<string, SkillStatus> = {};
    for (const skill of skills) {
      for (const scope of SCOPES) {
        const root = roots[scope];
        if (root) next[key(scope, skill.id)] = await skillStatus(skill, root.dir);
      }
    }
    setStatuses(next);
  }, [roots, skills]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // El aviso se va solo.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const run = async (skill: Skill, scope: SkillScope, action: Action) => {
    const root = roots[scope];
    if (!root || !catalog) return false;
    setBusy(true);
    let ok = true;
    try {
      if (action === "install") {
        await installSkill(skill, await downloadSkill(catalog.commit, skill), root);
        setNotice({ ok: true, text: s.restartHint });
      } else {
        await uninstallSkill(skill, root.dir);
        setNotice({ ok: true, text: s.removed });
      }
    } catch (error) {
      console.warn("skill", action, skill.id, error);
      setNotice({ ok: false, text: error instanceof IntegrityError ? s.integrity : s.failed });
      ok = false;
    }
    await refresh();
    setBusy(false);
    return ok;
  };

  // Solo las categorías que tienen skills, con cuántas hay.
  const categories = useMemo(
    () =>
      SKILL_CATEGORIES.map((c) => ({
        id: c,
        count: skills.filter((sk) => sk.category === c).length,
      })).filter((c) => c.count > 0),
    [skills],
  );

  const q = query.trim().toLowerCase();
  const visible = skills.filter((skill) => {
    if (category && skill.category !== category) return false;
    const installed = SCOPES.some((sc) => isInstalled(statuses[key(sc, skill.id)]));
    if (statusFilter === "installed" && !installed) return false;
    if (statusFilter === "available" && installed) return false;
    if (!q) return true;
    return [skill.name, skill.description, s.categories[skill.category]]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  if (!backend) {
    return (
      <section>
        <SectionHeader title={t.settings.sections.skills} description={s.description} />
        <p className="m-0 text-body text-ice/60">{s.noBackend}</p>
      </section>
    );
  }

  return (
    <section>
      <SectionHeader title={t.settings.sections.skills} description={s.description} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p
          role={fetchFailed ? "alert" : "status"}
          className={`m-0 text-caption ${fetchFailed ? (catalog ? "text-warn" : "text-err") : "text-ice/60"}`}
        >
          {fetchFailed
            ? catalog
              ? s.offlineCached
              : s.offline
            : catalog
              ? s.updatedAt(
                  new Date(catalog.fetchedAt).toLocaleString(t.locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                )
              : s.loading}
        </p>
        <button
          type="button"
          className={ghostClass}
          disabled={fetching}
          aria-busy={fetching}
          onClick={() => void update()}
        >
          {fetching ? s.refreshing : s.refresh}
        </button>
      </div>
      {skills.length === 0 ? (
        catalog && <p className="m-0 text-body text-ice/60">{s.empty}</p>
      ) : (
        <>
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <label htmlFor="skills-search" className="sr-only">
                {s.search}
              </label>
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ice/60" />
              <input
                id="skills-search"
                type="search"
                placeholder={s.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={`${fieldClass} w-full pl-[30px]`}
              />
            </div>
            <Segmented
              label={s.statusFilter}
              value={statusFilter}
              onChange={setStatusFilter}
              options={(["all", "installed", "available"] as const).map((v) => ({
                value: v,
                label: s.filter[v],
              }))}
            />
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <fieldset
              aria-label={s.categoryFilter}
              className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0"
            >
              <Chip on={category === null} onClick={() => setCategory(null)}>
                {s.all}
              </Chip>
              {categories.map((c) => (
                <Chip
                  key={c.id}
                  on={category === c.id}
                  onClick={() => setCategory(category === c.id ? null : c.id)}
                >
                  {s.categories[c.id]}
                  <span className="ml-1.5 text-ice/50 tabular-nums">{c.count}</span>
                </Chip>
              ))}
            </fieldset>
            <span className="text-caption text-ice/60 tabular-nums">
              {s.count(visible.length, skills.length)}
            </span>
          </div>

          {notice && (
            <p
              role={notice.ok ? "status" : "alert"}
              className={`m-0 mb-2.5 text-body ${notice.ok ? "text-ok" : "text-err"}`}
            >
              {notice.text}
            </p>
          )}

          {visible.length === 0 ? (
            <p className="m-0 rounded-xl border border-navy-800 border-dashed px-4 py-6 text-center text-body text-ice/60">
              {s.noResults}
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-navy-800 overflow-hidden rounded-xl border border-navy-800 bg-navy-950 p-0">
              {visible.map((skill) => (
                <SkillRow
                  key={skill.id}
                  skill={skill}
                  projectName={project?.name ?? null}
                  statusOf={(scope) => statuses[key(scope, skill.id)]}
                  busy={busy}
                  open={openId === skill.id}
                  choosing={choosingId === skill.id}
                  onToggle={() => {
                    setOpenId(openId === skill.id ? null : skill.id);
                    setChoosingId(null);
                  }}
                  onChoose={(on) => {
                    setOpenId(skill.id);
                    setChoosingId(on ? skill.id : null);
                  }}
                  onRun={(scope, action) => run(skill, scope, action)}
                  loadContent={() =>
                    catalog ? downloadSkillMd(catalog.commit, skill) : Promise.reject()
                  }
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex cursor-pointer items-center rounded-full border px-2.5 py-1 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${on ? "border-electric-400/60 bg-electric-400/12 text-ice" : "border-navy-800 bg-transparent text-ice/70 hover:border-ice/25 hover:text-ice"}`}
    >
      {children}
    </button>
  );
}

type SkillRowProps = {
  skill: Skill;
  projectName: string | null;
  statusOf: (scope: SkillScope) => SkillStatus | undefined;
  busy: boolean;
  open: boolean;
  choosing: boolean;
  onToggle: () => void;
  onChoose: (on: boolean) => void;
  onRun: (scope: SkillScope, action: Action) => Promise<boolean>;
  /** Descarga el `SKILL.md` para mostrarlo antes de instalar. */
  loadContent: () => Promise<string>;
};

/**
 * Una fila compacta del catálogo; al abrirla se ven los detalles. "Instalar" pregunta dónde
 * (en todos los proyectos o solo en el abierto).
 */
function SkillRow(props: SkillRowProps) {
  const { skill, projectName, statusOf, busy, open, choosing, onToggle, onChoose, onRun } = props;
  const { loadContent } = props;
  const s = useT().settings.skills;
  const [scope, setScope] = useState<SkillScope | null>(null);
  const [showContent, setShowContent] = useState(false);
  // `undefined`: aún no se pidió; `null`: falló la descarga.
  const [content, setContent] = useState<string | null | undefined>(undefined);
  const [loadingContent, setLoadingContent] = useState(false);

  const toggleContent = () => {
    setShowContent((v) => !v);
    if (content !== undefined && content !== null) return;
    setLoadingContent(true);
    loadContent()
      .then(setContent)
      .catch(() => setContent(null))
      .finally(() => setLoadingContent(false));
  };
  const detailsId = useId();

  const installedScopes = SCOPES.filter((sc) => isInstalled(statusOf(sc)));
  const outdated = installedScopes.some((sc) => statusOf(sc) === "outdated");
  const available = (sc: SkillScope) =>
    statusOf(sc) === "absent" && (sc === "user" || projectName !== null);
  const canInstall = SCOPES.some(available);

  const startInstall = () => {
    setScope(SCOPES.find(available) ?? null);
    onChoose(true);
  };

  const confirm = async () => {
    if (scope && (await onRun(scope, "install"))) onChoose(false);
  };

  const scopeLabel = (sc: SkillScope) =>
    sc === "user" ? s.user : projectName ? s.project(projectName) : s.noProject;
  const scopeHint = (sc: SkillScope) => {
    const st = statusOf(sc);
    if (isInstalled(st)) return s.already;
    if (st === "foreign") return s.foreign;
    if (sc === "project" && !projectName) return s.noProjectHint;
    return sc === "user" ? s.userHint : s.projectHint;
  };

  return (
    <li className={open ? "bg-navy-900/40" : undefined}>
      <div className="flex items-center gap-2 pr-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          aria-label={s.details(skill.name)}
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent py-2.5 pl-3.5 text-left text-ice transition-colors hover:bg-navy-900/60 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:-outline-offset-2 motion-reduce:transition-none"
        >
          <Chevron open={open} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate font-medium font-mono text-body">{skill.name}</span>
              <span className={`flex-none text-caption ${CATEGORY_TONE[skill.category]}`}>
                {s.categories[skill.category]}
              </span>
            </span>
            {!open && (
              <span className="block truncate text-caption text-ice/60">{skill.description}</span>
            )}
          </span>
        </button>
        <span className="flex flex-none items-center gap-2">
          {outdated ? (
            <StatusDot tone="warn">{s.outdated}</StatusDot>
          ) : installedScopes.length > 0 ? (
            <StatusDot tone="ok">{s.installed}</StatusDot>
          ) : null}
          {canInstall && !choosing && (
            <button type="button" className={primaryClass} disabled={busy} onClick={startInstall}>
              {s.install}
            </button>
          )}
        </span>
      </div>

      {open && (
        <div id={detailsId} className="flex flex-col gap-3 pr-4 pb-3.5 pl-[38px]">
          {skill.description && (
            <p className="m-0 text-body text-ice/75 [text-wrap:pretty]">{skill.description}</p>
          )}
          <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 text-caption text-ice/60">
            <span>{s.agents}</span>
            <span>{skill.license ? s.license(skill.license) : s.noLicense}</span>
            {skill.source && (
              <span className="min-w-0 truncate" title={skill.source}>
                {s.source}: {skill.source.replace(/^https?:\/\//, "")}
              </span>
            )}
          </p>

          {installedScopes.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {installedScopes.map((sc) => (
                <li key={sc} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="text-ok">
                      ✓
                    </span>
                    <span className="truncate">
                      {sc === "user"
                        ? s.installedIn.user
                        : s.installedIn.project(projectName ?? s.noProject)}
                    </span>
                  </span>
                  {statusOf(sc) === "outdated" && (
                    <button
                      type="button"
                      className={linkClass}
                      disabled={busy}
                      onClick={() => void onRun(sc, "install")}
                    >
                      {s.update}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${linkClass} text-ice/60`}
                    disabled={busy}
                    onClick={() => void onRun(sc, "remove")}
                  >
                    {s.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {choosing && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-1.5 p-0 font-medium text-caption text-ice/80">{s.where}</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {SCOPES.map((sc) => {
                  const enabled = available(sc);
                  const on = scope === sc;
                  return (
                    <label
                      key={sc}
                      className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors motion-reduce:transition-none ${enabled ? "cursor-pointer" : "cursor-default opacity-50"} ${on ? "border-electric-400 bg-electric-400/8" : "border-navy-800 hover:border-electric-400/40"}`}
                    >
                      <input
                        type="radio"
                        name={`skill-scope-${skill.id}`}
                        className="mt-[3px] accent-electric-400"
                        checked={on}
                        disabled={!enabled}
                        onChange={() => setScope(sc)}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-body">{scopeLabel(sc)}</span>
                        <span className="block text-caption text-ice/60">{scopeHint(sc)}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={primaryClass}
                  disabled={busy || scope === null}
                  onClick={() => void confirm()}
                >
                  {s.confirm}
                </button>
                <button
                  type="button"
                  className={ghostClass}
                  disabled={busy}
                  onClick={() => onChoose(false)}
                >
                  {s.cancel}
                </button>
              </div>
            </fieldset>
          )}

          <div>
            <button
              type="button"
              aria-expanded={showContent}
              onClick={toggleContent}
              className={linkClass}
            >
              {showContent ? s.hideContent : s.showContent}
            </button>
            {showContent && (
              <pre className="m-0 mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-navy-800 bg-navy-975 p-3 font-mono text-caption text-ice/85 [scrollbar-width:thin]">
                {loadingContent ? s.contentLoading : content === null ? s.contentFailed : content}
              </pre>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function StatusDot({ tone, children }: { tone: "ok" | "warn"; children: string }) {
  return (
    <span
      className={`flex items-center gap-1.5 text-caption ${tone === "ok" ? "text-ok" : "text-warn"}`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={`size-3.5 flex-none text-ice/50 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}
