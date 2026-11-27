import { type ReactNode, useEffect } from "react";
import { FileIcon } from "@/explorer/file-icons";
import { GIT_COLOR, GIT_LETTER, pathKey } from "@/explorer/git-index";
import { useT } from "@/i18n/i18n";
import type { GitPanel as GitPanelData } from "@/lib/ipc";
import { hasMod, modLabel } from "@/lib/platform";
import { useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { useGitStore } from "@/stores/git-store";
import { absoluteGitPath, splitGitPath } from "./git-paths";

/** Cada cuánto se vuelve a preguntar a git (solo con Lenz al frente). */
const AUTO_REFRESH_MS = 2500;

type GitFile = GitPanelData["changes"][number];

/**
 * Panel de git de la barra lateral (como "Control de código" de VS Code): rama con lo que falta
 * subir o bajar, el mensaje (con ✨ para que lo escriba Claude), "Commit y push" y los archivos
 * preparados y sin preparar.
 */
export function GitPanel({ onHide }: { onHide?: () => void } = {}) {
  const m = useT();
  const t = m.git;
  const root = useExplorerRoot();
  const toggle = useExplorerStore((s) => s.showSidebar);
  const panel = useGitStore((s) => s.panel);
  const loaded = useGitStore((s) => s.loaded);
  const busy = useGitStore((s) => s.busy);
  const error = useGitStore((s) => s.error);
  const text = useGitStore((s) => (s.panel ? (s.messages[s.panel.root] ?? "") : ""));
  const git = useGitStore.getState();

  // Se mantiene al día solo (un agente puede cambiar archivos o hacer commits).
  useEffect(() => {
    if (!root) return;
    const refresh = () => {
      if (document.hasFocus() && !document.hidden) void useGitStore.getState().refresh(root);
    };
    void useGitStore.getState().refresh(root);
    const id = window.setInterval(refresh, AUTO_REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, [root]);

  const hasChanges = !!panel && panel.staged.length + panel.changes.length > 0;
  const canCommit = hasChanges && text.trim().length > 0 && !busy;
  const keys = modLabel("Enter");

  /** Abre el archivo en el editor, con la ruta como la usa el explorador. */
  const open = (file: GitFile) => {
    if (!panel || file.change === "deleted" || file.path.endsWith("/")) return;
    const base = root && pathKey(root) === pathKey(panel.root) ? root : panel.root;
    void useExplorerStore.getState().openFile(absoluteGitPath(base, file.path));
  };

  return (
    <aside
      aria-label={t.title}
      className="flex h-full w-full select-none flex-col border-navy-800 border-r bg-navy-975"
    >
      <header className="flex h-[34px] shrink-0 items-center gap-0.5 border-navy-800 border-b pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-semibold text-body text-ice">{t.title}</span>
        {panel && (
          <IconButton label={t.refresh} onClick={() => root && void git.refresh(root)}>
            <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.7h-2.7" />
          </IconButton>
        )}
        <IconButton label={t.hide} onClick={onHide ?? (() => toggle("git"))}>
          <path d="M10 3.5L5.5 8l4.5 4.5" />
        </IconButton>
      </header>

      {!root || (loaded && !panel) ? (
        <p className="m-0 p-4 text-center text-ice/60 text-xs leading-relaxed">
          {root ? t.noRepo : t.noFolder}
        </p>
      ) : !panel ? null : (
        <>
          <Branch panel={panel} />

          <div className="flex shrink-0 flex-col gap-2 border-navy-800 border-b p-2.5">
            <div className="relative">
              <textarea
                aria-label={t.message}
                placeholder={t.messageHint(keys)}
                value={text}
                rows={3}
                disabled={busy === "suggest"}
                onChange={(e) => git.setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && hasMod(e.nativeEvent) && canCommit) {
                    e.preventDefault();
                    void git.commit(true);
                  }
                }}
                className="block w-full resize-none rounded-md border border-navy-800 bg-navy-950 py-1.5 pr-8 pl-2 font-sans text-body text-ice leading-snug placeholder:text-ice/60 focus:border-electric-400 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                aria-label={busy === "suggest" ? t.suggesting : t.suggest}
                title={busy === "suggest" ? t.suggesting : t.suggest}
                disabled={!hasChanges || busy !== null}
                onClick={() => void git.suggest()}
                className="absolute top-1 right-1 grid size-6 cursor-pointer place-items-center rounded border-0 bg-transparent text-electric-400 hover:bg-electric-400/15 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:opacity-40"
              >
                {busy === "suggest" ? <Spinner /> : <Sparkle />}
              </button>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!canCommit}
                onClick={() => void git.commit(true)}
                className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-electric-600 px-2 font-medium text-small text-white hover:bg-electric-400 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-1 disabled:cursor-default disabled:opacity-40"
              >
                {busy === "push" && <Spinner />}
                {t.commitPush}
              </button>
              <button
                type="button"
                disabled={!canCommit}
                onClick={() => void git.commit(false)}
                className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-navy-800 bg-transparent px-2.5 text-small text-ice hover:bg-ice/[0.06] focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:opacity-40"
              >
                {busy === "commit" && <Spinner />}
                {t.commit}
              </button>
            </div>
            {hasChanges && panel.staged.length === 0 && (
              <p className="m-0 text-caption text-ice/60 leading-snug">{t.allHint}</p>
            )}
            {error && (
              <p className="m-0 whitespace-pre-wrap break-words text-caption text-err leading-snug">
                {error}
              </p>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-1 [scrollbar-width:thin]">
            {!hasChanges && <p className="m-0 px-3 py-2 text-ice/60 text-xs">{t.clean}</p>}
            {panel.staged.length > 0 && (
              <FileGroup
                title={t.staged}
                files={panel.staged}
                allLabel={t.unstageAll}
                fileLabel={t.unstage}
                sign="minus"
                disabled={busy !== null}
                onAll={() => void git.stage(paths(panel.staged), false)}
                onFile={(f) => void git.stage([f.path], false)}
                onOpen={open}
              />
            )}
            {panel.changes.length > 0 && (
              <FileGroup
                title={t.changes}
                files={panel.changes}
                allLabel={t.stageAll}
                fileLabel={t.stage}
                sign="plus"
                disabled={busy !== null}
                onAll={() => void git.stage(paths(panel.changes), true)}
                onFile={(f) => void git.stage([f.path], true)}
                onOpen={open}
              />
            )}
          </div>
        </>
      )}
    </aside>
  );
}

const paths = (files: GitFile[]) => files.map((f) => f.path);

/** Rama actual, lo que falta subir o bajar y, si hay commits sin subir, el botón para subirlos. */
function Branch({ panel }: { panel: GitPanelData }) {
  const t = useT().git;
  const busy = useGitStore((s) => s.busy);
  const push = useGitStore((s) => s.push);
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-navy-800 border-b px-3 text-small">
      <svg
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        aria-hidden="true"
        className="flex-none text-electric-400"
      >
        <circle cx="4.5" cy="3.5" r="1.6" />
        <circle cx="4.5" cy="12.5" r="1.6" />
        <circle cx="11.5" cy="5.5" r="1.6" />
        <path d="M4.5 5.1v5.8M11.5 7.1c0 2.6-2.4 2.9-5.6 4.4" />
      </svg>
      <span
        className="min-w-0 flex-1 truncate font-medium font-mono text-ice"
        title={panel.upstream ?? t.noUpstream}
      >
        {panel.branch ?? t.detached}
      </span>
      {panel.behind > 0 && (
        <span title={t.behind(panel.behind)} className="flex-none font-mono text-ice/60">
          ↓{panel.behind}
        </span>
      )}
      {panel.ahead > 0 && (
        <button
          type="button"
          title={t.push(panel.ahead)}
          aria-label={t.push(panel.ahead)}
          disabled={busy !== null}
          onClick={() => void push()}
          className="flex flex-none cursor-pointer items-center gap-1 rounded border-0 bg-electric-600/20 px-1.5 py-0.5 font-mono text-electric-400 hover:bg-electric-600/35 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default disabled:opacity-50"
        >
          {busy === "push" ? <Spinner /> : "↑"}
          {panel.ahead}
        </button>
      )}
    </div>
  );
}

function FileGroup({
  title,
  files,
  allLabel,
  fileLabel,
  sign,
  disabled,
  onAll,
  onFile,
  onOpen,
}: {
  title: string;
  files: GitFile[];
  allLabel: string;
  fileLabel: (name: string) => string;
  sign: "plus" | "minus";
  disabled: boolean;
  onAll: () => void;
  onFile: (file: GitFile) => void;
  onOpen: (file: GitFile) => void;
}) {
  const t = useT().explorer;
  return (
    <section className="pb-1">
      <div className="group flex h-6 items-center gap-1 pr-1.5 pl-3 font-semibold text-caption text-ice/60 uppercase tracking-wider">
        <span className="flex-1">{title}</span>
        <span className="rounded-full bg-ice/10 px-1.5 font-mono text-micro text-ice/70 normal-case tracking-normal">
          {files.length}
        </span>
        <RowAction label={allLabel} sign={sign} disabled={disabled} onClick={onAll} />
      </div>
      {files.map((file) => {
        const { name, dir } = splitGitPath(file.path);
        return (
          <div
            key={file.path}
            className="group relative flex h-[22px] items-center gap-1.5 pr-1.5 pl-3 text-body hover:bg-ice/[0.06]"
          >
            <button
              type="button"
              title={file.path}
              onClick={() => onOpen(file)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-ice/85 focus-visible:outline-1 focus-visible:outline-electric-400"
            >
              <span aria-hidden className="grid w-4 flex-none place-items-center">
                <FileIcon name={name} />
              </span>
              <span
                className={`truncate ${file.change === "deleted" ? "line-through opacity-70" : ""}`}
              >
                {name}
              </span>
              {dir && <span className="min-w-0 truncate text-caption text-ice/60">{dir}</span>}
            </button>
            <RowAction
              label={fileLabel(name)}
              sign={sign}
              disabled={disabled}
              onClick={() => onFile(file)}
            />
            <span
              title={t.git[file.change]}
              className="w-3 flex-none text-center font-semibold text-caption"
              style={{ color: GIT_COLOR[file.change] }}
            >
              {GIT_LETTER[file.change]}
            </span>
          </div>
        );
      })}
    </section>
  );
}

/** "+" o "−" que aparece al pasar el mouse por la fila (o al llegar con el teclado). */
function RowAction({
  label,
  sign,
  disabled,
  onClick,
}: {
  label: string;
  sign: "plus" | "minus";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-5 flex-none cursor-pointer place-items-center rounded border-0 bg-transparent text-ice/70 opacity-0 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:cursor-default group-hover:opacity-100 disabled:group-hover:opacity-40"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d={sign === "plus" ? "M8 3v10M3 8h10" : "M3 8h10"} />
      </svg>
    </button>
  );
}

function Sparkle() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5l1.3 3.6 3.7 1.4-3.7 1.4L8 11.5 6.7 7.9 3 6.5l3.7-1.4zM12.5 10.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="flex-none animate-spin motion-reduce:animate-none"
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <path
        d="M8 2a6 6 0 0 1 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-6 flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}
