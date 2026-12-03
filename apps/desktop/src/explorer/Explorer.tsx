import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CanvasUsage } from "@/canvas/CanvasUsage";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import type { DirEntry } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import {
  isDirty,
  restoreExplorerRoot,
  useExplorerRoot,
  useExplorerStore,
} from "@/stores/explorer-store";
import { useSettingsStore } from "@/stores/settings-store";
import { FileIcon, FolderIcon } from "./file-icons";
import { dirChange, fileChange, GIT_COLOR, GIT_LETTER } from "./git-index";
import { baseName, dirName, isInside, joinPath } from "./paths";

/** Cada cuánto se revisan las carpetas abiertas en busca de cambios. */
const AUTO_REFRESH_MS = 2500;

/** Sangría de cada nivel del árbol, en px (como VS Code y Orca). */
const INDENT = 16;

/** Alto de cada fila del árbol (`h-[22px]` en `Row`): la lista virtual lo necesita fijo. */
const ROW_HEIGHT = 22;

/** Filas de más que se dibujan arriba y abajo de lo visible, para que el scroll no muestre huecos. */
const OVERSCAN = 12;

type Dirs = ReturnType<typeof useExplorerStore.getState>["dirs"];

/** Una fila del árbol ya aplanado: un archivo o carpeta, o el "cargando…"/error de una carpeta. */
type FlatRow =
  | { kind: "entry"; key: string; depth: number; parent: string; entry: DirEntry }
  | { kind: "loading"; key: string; depth: number }
  | { kind: "error"; key: string; depth: number; error: string }
  | { kind: "draft"; key: string; depth: number; dir: boolean; error: string | null };

type Draft = ReturnType<typeof useExplorerStore.getState>["draft"];

/**
 * El árbol como una lista plana, en el orden en que se ve: así solo se dibujan las filas que
 * están en pantalla, aunque la carpeta tenga miles de archivos abiertos.
 */
function flattenTree(
  dirs: Dirs,
  expanded: Record<string, boolean>,
  root: string,
  draft: Draft = null,
): FlatRow[] {
  const rows: FlatRow[] = [];
  const walk = (path: string, depth: number) => {
    // El nombre por escribir va primero en su carpeta, como en VS Code.
    if (draft?.parent === path) {
      rows.push({ kind: "draft", key: "draft", depth, dir: draft.dir, error: draft.error });
    }
    const dir = dirs[path];
    if (dir === undefined || dir === "loading") {
      rows.push({ kind: "loading", key: `${path}:loading`, depth });
      return;
    }
    if ("error" in dir) {
      rows.push({ kind: "error", key: `${path}:error`, depth, error: dir.error });
      return;
    }
    for (const entry of dir) {
      const child = joinPath(path, entry.name);
      rows.push({ kind: "entry", key: child, depth, parent: path, entry });
      if (entry.isDir && expanded[child]) walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

/** Qué filas caen dentro de lo visible del contenedor (más `OVERSCAN` de cada lado). */
function useVisibleRange(ref: { current: HTMLElement | null }, count: number) {
  const [range, setRange] = useState({ start: 0, end: 80 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const start = Math.max(0, Math.floor(el.scrollTop / ROW_HEIGHT) - OVERSCAN);
      const end = Math.min(
        count,
        Math.ceil((el.scrollTop + el.clientHeight) / ROW_HEIGHT) + OVERSCAN,
      );
      setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [ref, count]);
  return range;
}

type ExplorerProps = {
  /** Qué hace "Ocultar": por defecto, cierra la barra lateral de la vista Terminal. */
  onHide?: () => void;
  /** Consumo de los agentes al pie (el lienzo ya lo muestra por su cuenta). */
  usage?: boolean;
};

/** Barra lateral con el árbol de la carpeta abierta, como el explorador de VS Code. */
export function Explorer({ onHide, usage = true }: ExplorerProps = {}) {
  const t = useT().explorer;
  const root = useExplorerRoot();
  const chooseRoot = useExplorerStore((s) => s.chooseRoot);
  const refreshDir = useExplorerStore((s) => s.refreshDir);
  const toggleExplorer = useExplorerStore((s) => s.toggleExplorer);
  const expanded = useExplorerStore((s) => s.expanded);
  const dirs = useExplorerStore((s) => s.dirs);
  const draft = useExplorerStore((s) => s.draft);
  const startDraft = useExplorerStore((s) => s.startDraft);
  const startRename = useExplorerStore((s) => s.startRename);
  const [menu, setMenu] = useState<EntryMenu | null>(null);
  const [trashing, setTrashing] = useState<EntryTarget | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => (root ? flattenTree(dirs, expanded, root, draft) : []),
    [dirs, expanded, root, draft],
  );
  const range = useVisibleRange(treeRef, rows.length);

  // La fila del nombre nuevo tiene que verse (la lista solo dibuja lo visible): se lleva a la vista.
  const draftIndex = rows.findIndex((r) => r.kind === "draft");
  useEffect(() => {
    const el = treeRef.current;
    if (draftIndex < 0 || !el) return;
    const top = draftIndex * ROW_HEIGHT;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW_HEIGHT) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    }
  }, [draftIndex]);
  const error = useExplorerStore((s) => s.error);
  const showUsage = useSettingsStore((s) => s.settings.showUsage) && usage;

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

  const refreshOpen = () => {
    for (const [path, open] of Object.entries(expanded)) if (open) void refreshDir(path);
  };

  return (
    <aside
      aria-label={t.title}
      className="flex h-full w-full select-none flex-col border-navy-800 border-r bg-navy-975"
    >
      <header className="flex h-[34px] shrink-0 items-center gap-0.5 border-navy-800 border-b pr-1.5 pl-2.5">
        {root && <FolderIcon name={baseName(root)} open={false} />}
        <span
          className="ml-1.5 min-w-0 flex-1 truncate font-semibold text-body text-ice"
          title={root ?? undefined}
        >
          {root ? baseName(root) : t.title}
        </span>
        {root && (
          <>
            <IconButton label={t.create.newFile} onClick={() => void startDraft(false)}>
              <path d="M9 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4.5M9 1.5l3.5 3.5M9 1.5V5h3.5v3" />
              <path d="M12.5 10.5v4M10.5 12.5h4" />
            </IconButton>
            <IconButton label={t.create.newFolder} onClick={() => void startDraft(true)}>
              <path d="M8 13H1.5V3h4.5l1.5 1.5h7v4" />
              <path d="M12.5 10v4.5M10.25 12.25h4.5" />
            </IconButton>
          </>
        )}
        {root && (
          <IconButton label={t.refresh} onClick={refreshOpen}>
            <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.7h-2.7" />
          </IconButton>
        )}
        <IconButton label={t.openFolder} onClick={() => void chooseRoot()}>
          <path d="M1.5 4h4.5l1.5 1.5h7v7.5h-13z" />
          <path d="M8 7.5v4M6 9.5h4" />
        </IconButton>
        <IconButton label={t.hide} onClick={onHide ?? toggleExplorer}>
          <path d="M10 3.5L5.5 8l4.5 4.5" />
        </IconButton>
      </header>

      {error && <p className="m-0 px-3 py-1.5 text-caption text-err">{error}</p>}
      {menu && (
        <ExplorerMenu
          menu={menu}
          onClose={() => setMenu(null)}
          onCreate={(dir) => void startDraft(dir, menu.folder)}
          onRename={(path) => startRename(path)}
          onTrash={setTrashing}
        />
      )}
      {trashing && <TrashDialog target={trashing} onClose={() => setTrashing(null)} />}

      {root ? (
        <div
          ref={treeRef}
          role="tree"
          aria-label={baseName(root)}
          className="min-h-0 flex-1 overflow-y-auto px-1 py-1 [scrollbar-width:thin]"
          // Clic derecho: sobre una fila, crear ahí (o junto al archivo); en el fondo, en la raíz.
          onContextMenu={(e) => {
            e.preventDefault();
            const row = (e.target as Element).closest<HTMLElement>("[data-path]");
            const path = row?.dataset.path ?? root;
            const dir = row ? row.dataset.dir === "true" : true;
            setMenu({
              x: e.clientX,
              y: e.clientY,
              folder: dir ? path : dirName(path),
              target: row ? { path, dir } : null,
            });
          }}
          // F2 cambia el nombre y Supr (⌘⌫ en macOS) elimina la fila que tiene el foco.
          onKeyDown={(e) => {
            const row = (e.target as Element).closest<HTMLElement>("[data-path]");
            const path = row?.dataset.path;
            if (!row || !path || e.target instanceof HTMLInputElement) return;
            if (e.key === "F2") {
              e.preventDefault();
              startRename(path);
            } else if (e.key === "Delete" || (isMac && e.metaKey && e.key === "Backspace")) {
              e.preventDefault();
              setTrashing({ path, dir: row.dataset.dir === "true" });
            }
          }}
        >
          {/* Lista virtual: el alto total es el de todas las filas, pero solo se dibujan las que
          se ven. Cada fila se suscribe a su propio estado de git, así que tampoco cuestan las
          que están fuera de la vista. */}
          <div className="relative" style={{ height: rows.length * ROW_HEIGHT }}>
            {rows.slice(range.start, range.end).map((row, i) => (
              <div
                key={row.key}
                className="absolute inset-x-0"
                style={{ top: (range.start + i) * ROW_HEIGHT }}
              >
                <TreeRow row={row} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
          <p className="m-0 text-ice/60 text-xs leading-relaxed">{t.empty}</p>
          <button
            type="button"
            onClick={() => void chooseRoot()}
            className="cursor-pointer rounded-md border-0 bg-electric-600 px-3 py-1.5 font-medium text-white text-xs hover:bg-electric-400"
          >
            {t.openFolder}
          </button>
        </div>
      )}

      {/* Consumo de los agentes (como en el lienzo), al pie: siempre a la vista sin tapar las
      terminales. `empty:hidden`: sin uso registrado no queda una franja vacía. */}
      {showUsage && (
        <div className="shrink-0 border-navy-800 border-t p-2 empty:hidden">
          <CanvasUsage placement="sidebar" />
        </div>
      )}
    </aside>
  );
}

/** Una fila del árbol aplanado. */
function TreeRow({ row }: { row: FlatRow }) {
  const t = useT().explorer;
  if (row.kind === "loading") {
    return (
      <Row depth={row.depth} className="text-ice/60 italic">
        {t.loading}
      </Row>
    );
  }
  if (row.kind === "draft") return <DraftRow depth={row.depth} dir={row.dir} error={row.error} />;
  if (row.kind === "error") {
    return (
      <Row depth={row.depth} className="text-err/80" title={row.error}>
        {t.openFailed}
      </Row>
    );
  }
  return <Entry parent={row.parent} entry={row.entry} depth={row.depth} />;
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
  const open = useExplorerStore((s) => !!s.expanded[path]);
  const toggleDir = useExplorerStore((s) => s.toggleDir);
  const change = useExplorerStore((s) => (s.git ? dirChange(s.git, path) : null));
  const renaming = useExplorerStore((s) => s.renaming?.path === path);
  if (renaming) return <RenameRow path={path} depth={depth} dir />;

  return (
    <Row
      depth={depth}
      onClick={() => void toggleDir(path)}
      title={path}
      path={path}
      dir
      expanded={open}
      className={heavy ? "text-ice/60 italic" : "text-ice/85"}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`flex-none text-ice/60 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
      >
        <path d="M4.5 3l3 3-3 3" />
      </svg>
      <FolderIcon name={name} open={open} />
      <span className="truncate" style={change ? { color: GIT_COLOR[change] } : undefined}>
        {name}
      </span>
      {/* Como VS Code: un punto del color del cambio más importante de adentro. */}
      {change && (
        <span
          aria-hidden
          className="mr-1 ml-auto size-1.5 flex-none rounded-full opacity-80"
          style={{ background: GIT_COLOR[change] }}
        />
      )}
    </Row>
  );
}

function Entry({ parent, entry, depth }: { parent: string; entry: DirEntry; depth: number }) {
  const t = useT().explorer;
  const path = joinPath(parent, entry.name);
  const openFile = useExplorerStore((s) => s.openFile);
  const active = useExplorerStore((s) => s.activePath === path);
  const change = useExplorerStore((s) => (s.git ? fileChange(s.git, path) : null));
  const renaming = useExplorerStore((s) => s.renaming?.path === path);
  if (renaming && !entry.isDir) return <RenameRow path={path} depth={depth} dir={false} />;
  if (entry.isDir)
    return <DirRow path={path} name={entry.name} depth={depth} heavy={entry.heavy} />;
  return (
    <Row
      depth={depth}
      onClick={() => void openFile(path)}
      title={path}
      path={path}
      className={
        active
          ? "bg-electric-600/25 text-ice shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-electric-400)_55%,transparent)]"
          : entry.name.startsWith(".")
            ? "text-ice/60"
            : "text-ice/85"
      }
    >
      {/* Lugar de la flecha, para que el ícono quede alineado con el de las carpetas. */}
      <span aria-hidden className="w-3 flex-none" />
      <span aria-hidden className="grid w-4 flex-none place-items-center">
        <FileIcon name={entry.name} />
      </span>
      <span className="truncate" style={change ? { color: GIT_COLOR[change] } : undefined}>
        {entry.name}
      </span>
      {change && (
        <span
          title={t.git[change]}
          className="ml-auto flex-none pr-1 pl-2 font-semibold text-caption tracking-wide"
          style={{ color: GIT_COLOR[change] }}
        >
          {GIT_LETTER[change]}
        </span>
      )}
    </Row>
  );
}

function Row({
  depth,
  onClick,
  title,
  path,
  dir = false,
  expanded,
  className = "",
  children,
}: {
  depth: number;
  onClick?: () => void;
  title?: string;
  /** Ruta de la fila: el menú del clic derecho la lee de `data-path`. */
  path?: string;
  dir?: boolean;
  expanded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  // Una guía vertical por nivel, como en VS Code.
  const guides = Array.from({ length: depth }, (_, i) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: las guías no cambian de orden.
      key={i}
      aria-hidden
      className="absolute top-0 bottom-0 w-px bg-ice/[0.09]"
      style={{ left: 13 + i * INDENT }}
    />
  ));
  const base = "relative flex h-[22px] w-full items-center gap-1.5 rounded pr-2 text-body";
  const style = { paddingLeft: 7 + depth * INDENT };
  if (!onClick) {
    return (
      <div className={`${base} ${className}`} style={style}>
        {guides}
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
      data-path={path}
      data-dir={path ? String(dir) : undefined}
      onClick={onClick}
      className={`${base} cursor-pointer border-0 text-left hover:bg-ice/[0.06] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400 ${className}`}
      style={style}
    >
      {guides}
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

/** Fila para escribir el nombre del archivo o carpeta nuevo. Enter crea, Esc cancela. */
function DraftRow({ depth, dir, error }: { depth: number; dir: boolean; error: string | null }) {
  const t = useT().explorer.create;
  const commitDraft = useExplorerStore((s) => s.commitDraft);
  const cancelDraft = useExplorerStore((s) => s.cancelDraft);
  const [name, setName] = useState("");
  /** Ya se creó o canceló: el blur que viene después no hace nada. */
  const done = useRef(false);

  const commit = async () => {
    if (done.current) return;
    if (!name.trim()) {
      done.current = true;
      cancelDraft();
      return;
    }
    done.current = await commitDraft(name);
  };

  return (
    <Row depth={depth} className="text-ice">
      <span aria-hidden className="w-3 flex-none" />
      <span aria-hidden className="grid w-4 flex-none place-items-center">
        {dir ? <FolderIcon name={name} open={false} /> : <FileIcon name={name || "x"} />}
      </span>
      <input
        // biome-ignore lint/a11y/noAutofocus: se abre para escribir el nombre.
        autoFocus
        value={name}
        aria-label={dir ? t.folderLabel : t.fileLabel}
        aria-invalid={!!error}
        title={error ?? t.hint}
        spellCheck={false}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            void commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            done.current = true;
            cancelDraft();
          }
        }}
        // Al salir: se crea si hay nombre (como VS Code); si no sirvió, se descarta.
        onBlur={() => {
          void commit().then(() => {
            if (!done.current) {
              done.current = true;
              cancelDraft();
            }
          });
        }}
        className={`h-[20px] min-w-0 flex-1 rounded border bg-navy-950 px-1 text-body text-ice outline-none ${
          error ? "border-err" : "border-electric-400"
        }`}
      />
      {error && (
        <span role="alert" className="sr-only">
          {error}
        </span>
      )}
    </Row>
  );
}

type EntryTarget = { path: string; dir: boolean };

/** Dónde se abrió el menú: la carpeta donde crear y la fila (si fue sobre una). */
type EntryMenu = { x: number; y: number; folder: string; target: EntryTarget | null };

/** Menú del clic derecho del árbol: crear un archivo o una carpeta en `menu.folder`. */
function ExplorerMenu({
  menu,
  onClose,
  onCreate,
  onRename,
  onTrash,
}: {
  menu: EntryMenu;
  onClose: () => void;
  onCreate: (dir: boolean) => void;
  onRename: (path: string) => void;
  onTrash: (target: EntryTarget) => void;
}) {
  const t = useT().explorer.create;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  // Que no se salga de la ventana, y el foco al primer ítem (para usarlo con el teclado).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.min(menu.x, window.innerWidth - width - 8),
      top: Math.min(menu.y, window.innerHeight - height - 8),
    });
    el.querySelector<HTMLButtonElement>("button")?.focus();
  }, [menu.x, menu.y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const item = (label: string, action: () => void, keys?: string, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onClose();
        action();
      }}
      className={`flex w-full cursor-pointer items-center justify-between gap-6 rounded-md border-0 bg-transparent px-2.5 py-1.5 text-left text-body focus-visible:outline-none ${
        danger
          ? "text-ice/85 hover:bg-err/15 hover:text-err focus:bg-err/15 focus:text-err"
          : "text-ice/85 hover:bg-navy-800 hover:text-ice focus:bg-navy-800 focus:text-ice"
      }`}
    >
      {label}
      {keys && <span className="text-caption text-ice/60">{keys}</span>}
    </button>
  );
  const { target } = menu;

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t.menu(baseName(target?.path ?? menu.folder))}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          return;
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const buttons = [...(ref.current?.querySelectorAll("button") ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = (at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
      className="fixed z-50 min-w-[180px] rounded-lg border border-navy-800 bg-navy-900 p-1 shadow-overlay"
      style={pos}
    >
      {item(t.newFile, () => onCreate(false))}
      {item(t.newFolder, () => onCreate(true))}
      {target && (
        <>
          <hr className="mx-1 my-1 border-0 border-navy-800 border-t" />
          {item(t.rename, () => onRename(target.path), "F2")}
          {item(t.trash, () => onTrash(target), isMac ? "⌘⌫" : t.deleteKey, true)}
        </>
      )}
    </div>
  );
}

/** El nombre de una fila, editable. Enter guarda, Esc cancela; queda elegido el nombre sin la extensión. */
function RenameRow({ path, depth, dir }: { path: string; depth: number; dir: boolean }) {
  const t = useT().explorer.create;
  const error = useExplorerStore((s) => s.renaming?.error ?? null);
  const commitRename = useExplorerStore((s) => s.commitRename);
  const cancelRename = useExplorerStore((s) => s.cancelRename);
  const original = baseName(path);
  const [name, setName] = useState(original);
  const ref = useRef<HTMLInputElement>(null);
  /** Ya se guardó o canceló: el blur que viene después no hace nada. */
  const done = useRef(false);

  // Como VS Code: queda elegido el nombre sin la extensión, listo para escribir encima.
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus();
    const dot = original.lastIndexOf(".");
    input.setSelectionRange(0, !dir && dot > 0 ? dot : original.length);
  }, [original, dir]);

  const commit = async () => {
    if (done.current) return;
    done.current = await commitRename(name);
  };

  return (
    <Row depth={depth} className="text-ice">
      <span aria-hidden className="w-3 flex-none" />
      <span aria-hidden className="grid w-4 flex-none place-items-center">
        {dir ? <FolderIcon name={name} open={false} /> : <FileIcon name={name || original} />}
      </span>
      <input
        ref={ref}
        value={name}
        aria-label={t.renameLabel(original)}
        aria-invalid={!!error}
        title={error ?? t.renameHint}
        spellCheck={false}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            void commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            done.current = true;
            cancelRename();
          }
        }}
        // Al salir se guarda (como VS Code); si el nombre no sirvió, queda como estaba.
        onBlur={() => {
          void commit().then(() => {
            if (!done.current) {
              done.current = true;
              cancelRename();
            }
          });
        }}
        className={`h-[20px] min-w-0 flex-1 rounded border bg-navy-950 px-1 text-body text-ice outline-none ${
          error ? "border-err" : "border-electric-400"
        }`}
      />
      {error && (
        <span role="alert" className="sr-only">
          {error}
        </span>
      )}
    </Row>
  );
}

/** Confirma antes de mandar algo a la papelera. */
function TrashDialog({ target, onClose }: { target: EntryTarget; onClose: () => void }) {
  const t = useT().explorer.create;
  const ref = useRef<HTMLDialogElement>(null);
  const trash = useExplorerStore((s) => s.trash);
  const unsaved = useExplorerStore((s) =>
    s.files.some((f) => isInside(f.path, target.path) && isDirty(f)),
  );
  const [busy, setBusy] = useState(false);
  const name = baseName(target.path);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const confirm = async () => {
    setBusy(true);
    await trash(target.path);
    onClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="explorer-trash-title"
      onClose={onClose}
      // Clic en el fondo (fuera de la tarjeta) cierra.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[min(400px,calc(100vw-2rem))] rounded-xl border border-navy-800 bg-navy-900 p-0 text-ice shadow-overlay backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-3 p-4">
        <h2 id="explorer-trash-title" className="m-0 break-all font-semibold text-body">
          {t.trashTitle(name)}
        </h2>
        <p className="m-0 text-ice/70 text-small">{target.dir ? t.trashDirText : t.trashText}</p>
        {unsaved && <p className="m-0 text-small text-warn">{t.trashUnsaved}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="cursor-pointer rounded-md border-0 bg-err px-3 py-1.5 font-medium text-white text-xs transition-colors hover:bg-err/85 focus-visible:outline-2 focus-visible:outline-electric-400 disabled:opacity-40"
          >
            {t.trashConfirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}
