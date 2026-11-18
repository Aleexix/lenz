import { type ReactNode, useEffect } from "react";
import { useT } from "@/i18n/i18n";
import type { DirEntry } from "@/lib/ipc";
import { restoreExplorerRoot, useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { baseName, extension, joinPath } from "./paths";

/** Cada cuánto se revisan las carpetas abiertas en busca de cambios. */
const AUTO_REFRESH_MS = 2500;

/** Color del ícono de un archivo según su tipo. */
function fileColor(name: string): string {
  const ext = extension(name);
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return "text-electric-400";
  if (["html", "htm", "vue", "svelte"].includes(ext)) return "text-orange-300";
  if (["css", "scss", "less"].includes(ext)) return "text-pink-300";
  if (["json", "toml", "yaml", "yml"].includes(ext)) return "text-amber-300";
  if (["md", "mdx", "txt"].includes(ext)) return "text-ice/70";
  if (["rs", "go", "py", "java", "cs", "rb", "php"].includes(ext)) return "text-emerald-300";
  if (["png", "jpg", "jpeg", "gif", "svg", "webp", "ico"].includes(ext)) return "text-violet-300";
  return "text-ice/45";
}

/** Barra lateral con el árbol de la carpeta abierta, como el explorador de VS Code. */
export function Explorer() {
  const t = useT().explorer;
  const root = useExplorerRoot();
  const chooseRoot = useExplorerStore((s) => s.chooseRoot);
  const refreshDir = useExplorerStore((s) => s.refreshDir);
  const expanded = useExplorerStore((s) => s.expanded);
  const error = useExplorerStore((s) => s.error);

  // La carpeta recordada de la sesión anterior se carga al abrir el explorador.
  useEffect(() => {
    if (root) restoreExplorerRoot();
  }, [root]);

  // Se actualiza solo: archivos creados, pegados o borrados (por ti o por un agente) aparecen
  // sin tocar "Actualizar". Solo mientras Lenz tiene el foco, para no gastar en segundo plano.
  useEffect(() => {
    if (!root) return;
    const refresh = () => {
      if (document.hasFocus() && !document.hidden) {
        void useExplorerStore.getState().refreshExpanded();
      }
    };
    const id = window.setInterval(refresh, AUTO_REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, [root]);

  const collapseAll = () => useExplorerStore.setState({ expanded: root ? { [root]: true } : {} });
  const refreshOpen = () => {
    for (const [path, open] of Object.entries(expanded)) if (open) void refreshDir(path);
  };

  return (
    <aside
      aria-label={t.title}
      className="flex h-full w-full flex-col border-navy-800 border-r bg-navy-975/85 backdrop-blur-sm"
    >
      <header className="flex h-8 shrink-0 items-center gap-1 border-navy-800 border-b pr-1 pl-3">
        <span className="flex-1 font-mono text-[10.5px] text-ice/45 uppercase tracking-[0.14em]">
          {t.title}
        </span>
        {root && (
          <>
            <IconButton label={t.refresh} onClick={refreshOpen}>
              <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.7h-2.7" />
            </IconButton>
            <IconButton label={t.collapseAll} onClick={collapseAll}>
              <path d="M4 6l4 4 4-4" />
              <path d="M4 2.5h8" />
            </IconButton>
          </>
        )}
        <IconButton label={t.openFolder} onClick={() => void chooseRoot()}>
          <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
        </IconButton>
      </header>

      {error && <p className="m-0 px-3 py-1.5 text-[11px] text-red-300">{error}</p>}

      {root ? (
        <div
          role="tree"
          aria-label={baseName(root)}
          className="min-h-0 flex-1 overflow-y-auto py-1"
        >
          <DirRow path={root} name={baseName(root)} depth={0} heavy={false} />
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
          <p className="m-0 text-ice/55 text-xs leading-relaxed">{t.empty}</p>
          <button
            type="button"
            onClick={() => void chooseRoot()}
            className="cursor-pointer rounded-md border-0 bg-electric-600 px-3 py-1.5 font-mono text-white text-xs hover:bg-electric-400"
          >
            {t.openFolder}
          </button>
        </div>
      )}
    </aside>
  );
}

function DirRow({
  path,
  name,
  depth,
  heavy,
}: {
  path: string;
  name: string;
  depth: number;
  heavy: boolean;
}) {
  const t = useT().explorer;
  const open = useExplorerStore((s) => !!s.expanded[path]);
  const dir = useExplorerStore((s) => s.dirs[path]);
  const toggleDir = useExplorerStore((s) => s.toggleDir);

  return (
    <>
      <Row
        depth={depth}
        onClick={() => void toggleDir(path)}
        title={path}
        expanded={open}
        className={heavy ? "text-ice/35" : depth === 0 ? "font-semibold text-ice" : "text-ice/80"}
      >
        <span
          aria-hidden
          className={`inline-block w-3 text-[9px] text-ice/40 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        >
          ▶
        </span>
        <span className="truncate">{name}</span>
      </Row>
      {open &&
        (dir === undefined || dir === "loading" ? (
          <Row depth={depth + 1} className="text-ice/35 italic">
            {t.loading}
          </Row>
        ) : "error" in dir ? (
          <Row depth={depth + 1} className="text-red-300/80" title={dir.error}>
            {t.openFailed}
          </Row>
        ) : (
          dir.map((entry) => (
            <Entry key={entry.name} parent={path} entry={entry} depth={depth + 1} />
          ))
        ))}
    </>
  );
}

function Entry({ parent, entry, depth }: { parent: string; entry: DirEntry; depth: number }) {
  const path = joinPath(parent, entry.name);
  const openFile = useExplorerStore((s) => s.openFile);
  const active = useExplorerStore((s) => s.activePath === path);
  if (entry.isDir)
    return <DirRow path={path} name={entry.name} depth={depth} heavy={entry.heavy} />;
  return (
    <Row
      depth={depth}
      onClick={() => void openFile(path)}
      title={path}
      className={active ? "bg-electric-600/20 text-ice" : "text-ice/75"}
    >
      <span
        aria-hidden
        className={`inline-block w-3 text-center text-[10px] ${fileColor(entry.name)}`}
      >
        ●
      </span>
      <span className={`truncate ${entry.name.startsWith(".") ? "text-ice/45" : ""}`}>
        {entry.name}
      </span>
    </Row>
  );
}

function Row({
  depth,
  onClick,
  title,
  expanded,
  className = "",
  children,
}: {
  depth: number;
  onClick?: () => void;
  title?: string;
  expanded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const style = { paddingLeft: 10 + depth * 12 };
  if (!onClick) {
    return (
      <div
        className={`flex h-6 items-center gap-1.5 pr-2 font-mono text-[11.5px] ${className}`}
        style={style}
      >
        {children}
      </div>
    );
  }
  return (
    <button
      type="button"
      role="treeitem"
      aria-expanded={expanded}
      title={title}
      onClick={onClick}
      className={`flex h-6 w-full items-center gap-1.5 pr-2 text-left font-mono text-[11.5px] transition-colors hover:bg-navy-800/60 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400 motion-reduce:transition-none ${className}`}
      style={style}
    >
      {children}
    </button>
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
      className="flex size-6 items-center justify-center rounded text-ice/50 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}
