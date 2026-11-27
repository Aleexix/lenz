import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import {
  CollapseAllIcon,
  FolderSettingsIcon,
  NewFolderIcon,
  NewNoteIcon,
  PinIcon,
  PlusIcon,
  SidebarIcon,
  SortIcon,
} from "@/components/ui/icons";
import { FileIcon, FolderIcon } from "@/explorer/file-icons";
import { t as messages, useT } from "@/i18n/i18n";
import { revealPath } from "@/lib/ipc";
import { hasMod, isMac } from "@/lib/platform";
import { useNotesStore, vaultName } from "@/stores/notes-store";
import { useSettingsStore } from "@/stores/settings-store";
import { showToast } from "@/stores/toast-store";
import { consumeDragClick, startNoteDrag, useNoteDrag } from "./note-drag";
import {
  absolutePath,
  buildTree,
  flattenTree,
  isInside,
  type NoteNode,
  nameOf,
  noteTitle,
  parentOf,
} from "./note-paths";

/** Mandar a la papelera: Supr en Windows; Cmd+⌫ en macOS (como en el Finder) o Supr. */
const isTrashKey = (e: KeyboardEvent) =>
  e.key === "Delete" || (isMac && hasMod(e) && e.key === "Backspace");

const trashKeys = (deleteKey: string) => (isMac ? "⌘⌫" : deleteKey);

/** Sangría de cada nivel del árbol, en px (como el explorador). */
const INDENT = 14;

/** "hace 3 min", "hace 2 h": cuándo se tocó una nota por última vez. */
function ago(ms: number): string {
  const time = messages().time;
  const min = Math.floor((Date.now() - ms) / 60_000);
  if (min < 1) return time.now;
  if (min < 60) return time.minutesAgo(min);
  const h = Math.floor(min / 60);
  return h < 24 ? time.hoursAgo(h) : time.daysAgo(Math.floor(h / 24));
}

const copy = (text: string, done: string) =>
  void navigator.clipboard
    .writeText(text)
    .then(() => showToast(done))
    .catch(() => showToast(messages().notes.copyFailed));

const fileNode = (path: string): NoteNode => ({
  path,
  name: nameOf(path),
  isDir: false,
  modified: 0,
  count: 0,
  children: [],
});

type Menu = { node: NoteNode | null; x: number; y: number };

/** Barra lateral de la vista Notas: fijadas arriba y la bóveda como árbol de carpetas y notas. */
export function NoteTree({ vault, onHide }: { vault: string; onHide: () => void }) {
  const t = useT().notes;
  const entries = useNotesStore((s) => s.entries);
  const expanded = useNotesStore((s) => s.expanded);
  const error = useNotesStore((s) => s.error);
  const revealed = useNotesStore((s) => s.revealed);
  const sort = useSettingsStore((s) => s.settings.notesSort);
  const pinned = useSettingsStore((s) => s.settings.notesPinned);
  const update = useSettingsStore((s) => s.update);
  const dropRoot = useNoteDrag((s) => s.path !== null && s.over === "");
  const tree = useMemo(() => (entries ? buildTree(entries, sort) : []), [entries, sort]);
  const rows = useMemo(() => flattenTree(tree, expanded), [tree, expanded]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [trashing, setTrashing] = useState<NoteNode | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const known = useMemo(() => new Set((entries ?? []).map((e) => e.path)), [entries]);
  const pinnedNotes = pinned.filter((p) => known.has(p));

  const openMenu = (node: NoteNode | null, x: number, y: number) => setMenu({ node, x, y });
  const store = useNotesStore.getState;

  // «Mostrar en el árbol»: la fila se lleva a la vista (las carpetas ya se abrieron).
  useEffect(() => {
    if (!revealed) return;
    const id = requestAnimationFrame(() => {
      const row = treeRef.current?.querySelector<HTMLElement>(
        `[role=treeitem][data-path="${CSS.escape(revealed.path)}"]`,
      );
      row?.scrollIntoView({ block: "nearest" });
      row?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [revealed]);

  // Flechas, Inicio y Fin para moverse por el árbol, como en el explorador de archivos.
  const onTreeKeyDown = (e: KeyboardEvent) => {
    const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const buttons = [
      ...(treeRef.current?.querySelectorAll<HTMLElement>("[role=treeitem][data-path]") ?? []),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const focusPath = (p: string) =>
      treeRef.current
        ?.querySelector<HTMLElement>(`[role=treeitem][data-path="${CSS.escape(p)}"]`)
        ?.focus();
    if (e.key === "Home") return void buttons[0]?.focus();
    if (e.key === "End") return void buttons[buttons.length - 1]?.focus();
    if (e.key === "ArrowDown") return void buttons[Math.min(buttons.length - 1, at + 1)]?.focus();
    if (e.key === "ArrowUp") return void buttons[Math.max(0, at - 1)]?.focus();
    const node = rows.find((r) => r.node.path === buttons[at]?.dataset.path)?.node;
    if (!node) return;
    if (e.key === "ArrowRight") {
      if (!node.isDir) return;
      if (!expanded[node.path]) store().toggleDir(node.path);
      else if (node.children[0]) focusPath(node.children[0].path);
    } else if (node.isDir && expanded[node.path]) {
      store().toggleDir(node.path);
    } else if (parentOf(node.path)) {
      focusPath(parentOf(node.path));
    }
  };

  const nextSort = sort === "name" ? "modified" : "name";

  return (
    <aside
      aria-label={t.title}
      className="flex h-full w-full select-none flex-col border-navy-800 border-r bg-navy-975"
    >
      <header className="flex h-[34px] shrink-0 items-center gap-0.5 border-navy-800 border-b pr-1.5 pl-3">
        <button
          type="button"
          title={t.revealVault(vault)}
          onClick={() => void revealPath(vault).catch(() => {})}
          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-semibold text-body text-ice hover:text-electric-400"
        >
          {vaultName(vault)}
        </button>
        <IconButton label={t.newNote} onClick={() => void store().createNote()}>
          <NewNoteIcon className="size-3.5" />
        </IconButton>
        <IconButton label={t.newFolder} onClick={() => void store().createFolder()}>
          <NewFolderIcon className="size-3.5" />
        </IconButton>
        <IconButton
          label={t.sortBy[nextSort]}
          title={`${t.sortedBy[sort]} · ${t.sortBy[nextSort]}`}
          pressed={sort === "modified"}
          onClick={() => update({ notesSort: nextSort })}
        >
          <SortIcon className="size-3.5" />
        </IconButton>
        <IconButton label={t.collapseAll} onClick={() => store().collapseAll()}>
          <CollapseAllIcon className="size-3.5" />
        </IconButton>
        <IconButton label={t.changeVault} onClick={() => void store().chooseVault()}>
          <FolderSettingsIcon className="size-3.5" />
        </IconButton>
        <IconButton label={t.hideTree} onClick={onHide}>
          <SidebarIcon className="size-3.5" />
        </IconButton>
      </header>

      {error && <p className="m-0 px-3 py-1.5 text-caption text-err">{error}</p>}

      {pinnedNotes.length > 0 && (
        <section aria-label={t.pinned} className="shrink-0 border-navy-800 border-b px-1 py-1">
          <h3 className="m-0 flex items-center gap-1.5 px-2 pt-0.5 pb-1 font-medium text-[10.5px] text-ice/50 uppercase tracking-[0.08em]">
            <PinIcon className="size-3" />
            {t.pinned}
          </h3>
          {pinnedNotes.map((path) => (
            <PinnedRow key={path} path={path} onMenu={openMenu} />
          ))}
        </section>
      )}

      {/* El fondo del árbol es la raíz de la bóveda: se le puede soltar una nota y tiene su menú. */}
      <div
        ref={treeRef}
        role="tree"
        aria-label={t.tree}
        data-drop-dir=""
        onKeyDown={onTreeKeyDown}
        className={`min-h-0 flex-1 overflow-y-auto px-1 py-1 [scrollbar-width:thin] ${
          dropRoot
            ? "bg-electric-400/[0.06] shadow-[inset_0_0_0_1px_var(--color-electric-400)]"
            : ""
        }`}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu(null, e.clientX, e.clientY);
        }}
      >
        {entries === null ? (
          <p className="m-0 px-2 py-1.5 text-caption text-ice/60 italic">{t.loading}</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-2 py-2">
            <p className="m-0 text-caption text-ice/60">{t.noNotes}</p>
            <Button onClick={() => void store().createNote("")}>{t.newNote}</Button>
          </div>
        ) : (
          rows.map((row) => (
            <TreeRow
              key={row.node.path}
              node={row.node}
              depth={row.depth}
              onMenu={openMenu}
              onTrash={setTrashing}
            />
          ))
        )}
      </div>

      <DragGhost />
      {menu && (
        <ContextMenu
          menu={menu}
          vault={vault}
          onClose={() => setMenu(null)}
          onTrash={(node) => setTrashing(node)}
        />
      )}
      {trashing && <TrashDialog node={trashing} onClose={() => setTrashing(null)} />}
    </aside>
  );
}

/** Una nota fijada (arriba del árbol). */
function PinnedRow({
  path,
  onMenu,
}: {
  path: string;
  onMenu: (node: NoteNode, x: number, y: number) => void;
}) {
  const active = useNotesStore((s) => s.active === path);
  return (
    <button
      type="button"
      title={path}
      onClick={() => void useNotesStore.getState().openNote(path)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(fileNode(path), e.clientX, e.clientY);
      }}
      className={`flex h-[24px] w-full cursor-pointer items-center gap-1.5 rounded border-0 px-2 text-left text-body focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400 ${
        active ? "bg-electric-600/25 text-ice" : "bg-transparent text-ice/85 hover:bg-ice/[0.06]"
      }`}
    >
      <FileIcon name={nameOf(path)} />
      <span className="truncate">{noteTitle(path)}</span>
      {parentOf(path) && (
        <span className="ml-auto min-w-0 truncate text-caption text-ice/40">{parentOf(path)}</span>
      )}
    </button>
  );
}

function TreeRow({
  node,
  depth,
  onMenu,
  onTrash,
}: {
  node: NoteNode;
  depth: number;
  onMenu: (node: NoteNode, x: number, y: number) => void;
  onTrash: (node: NoteNode) => void;
}) {
  const t = useT().notes;
  const open = useNotesStore((s) => !!s.expanded[node.path]);
  const active = useNotesStore((s) => s.active === node.path);
  const renaming = useNotesStore((s) => s.renaming === node.path);
  const target = useNotesStore((s) => node.isDir && s.targetDir === node.path);
  const pinned = useSettingsStore((s) => !node.isDir && s.settings.notesPinned.includes(node.path));
  const dragged = useNoteDrag((s) => s.path !== null && isInside(node.path, s.path));
  const dropHere = useNoteDrag((s) => s.path !== null && node.isDir && s.over === node.path);
  const label = node.isDir ? node.name : noteTitle(node.path);

  const activate = () => {
    if (consumeDragClick()) return;
    const store = useNotesStore.getState();
    if (node.isDir) store.toggleDir(node.path);
    else void store.openNote(node.path);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "F2") {
      e.preventDefault();
      useNotesStore.getState().startRename(node.path);
    } else if (isTrashKey(e)) {
      e.preventDefault();
      onTrash(node);
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      onMenu(node, rect.left + 24, rect.bottom);
    }
  };

  // Una guía vertical por nivel, como en el explorador.
  const guides = Array.from({ length: depth }, (_, i) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: las guías no cambian de orden.
      key={i}
      aria-hidden
      className="absolute top-0 bottom-0 w-px bg-ice/[0.09]"
      style={{ left: 12 + i * INDENT }}
    />
  ));

  const tone = dropHere
    ? "bg-electric-400/15 text-ice shadow-[inset_0_0_0_1px_var(--color-electric-400)]"
    : active
      ? "bg-electric-600/25 text-ice shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-electric-400)_55%,transparent)]"
      : target
        ? "bg-ice/[0.04] text-ice"
        : "text-ice/85";

  const title = node.isDir
    ? t.folderInfo(node.path, node.count)
    : `${node.path} · ${t.editedAgo(ago(node.modified))}`;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: el menú de la fila también se abre con el teclado (tecla Menú o Shift+F10 sobre su botón).
    <div
      data-drop-dir={node.isDir ? node.path : parentOf(node.path)}
      className={`group relative flex h-[24px] w-full items-center gap-1.5 rounded pr-1.5 text-body hover:bg-ice/[0.06] ${tone} ${dragged ? "opacity-40" : ""}`}
      style={{ paddingLeft: 6 + depth * INDENT }}
      onContextMenu={(e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(node, e.clientX, e.clientY);
      }}
    >
      {guides}
      {node.isDir ? (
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
      ) : (
        <span aria-hidden className="w-3 flex-none" />
      )}
      {node.isDir ? <FolderIcon name={node.name} open={open} /> : <FileIcon name={node.name} />}
      {renaming ? (
        <RenameField node={node} />
      ) : (
        <button
          type="button"
          role="treeitem"
          data-path={node.path}
          aria-expanded={node.isDir ? open : undefined}
          aria-selected={active}
          title={title}
          onClick={activate}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => startNoteDrag(e, node.path, node.isDir)}
          onDoubleClick={() => !node.isDir && useNotesStore.getState().startRename(node.path)}
          className="absolute inset-0 cursor-pointer rounded border-0 bg-transparent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
        >
          <span className="sr-only">{label}</span>
        </button>
      )}
      {!renaming && (
        <span aria-hidden className="pointer-events-none min-w-0 flex-1 truncate">
          {label}
        </span>
      )}
      {!renaming && pinned && (
        <PinIcon className="pointer-events-none size-3 flex-none text-electric-400/70" />
      )}
      {!renaming && node.isDir && (
        <>
          <span
            aria-hidden
            className="pointer-events-none flex-none text-caption text-ice/35 tabular-nums group-hover:hidden"
          >
            {node.count || ""}
          </span>
          {/* Al pasar el mouse, un + para crear una nota adentro sin abrir el menú. */}
          <button
            type="button"
            aria-label={t.newNoteIn(node.name)}
            title={t.newNoteIn(node.name)}
            onClick={(e) => {
              e.stopPropagation();
              void useNotesStore.getState().createNote(node.path);
            }}
            className="relative z-[1] hidden size-[18px] flex-none cursor-pointer place-items-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:grid group-hover:grid"
          >
            <PlusIcon className="size-3" />
          </button>
        </>
      )}
    </div>
  );
}

/** Lo que se arrastra, siguiendo al puntero, y a dónde iría. */
function DragGhost() {
  const t = useT().notes;
  const path = useNoteDrag((s) => s.path);
  const isDir = useNoteDrag((s) => s.isDir);
  const x = useNoteDrag((s) => s.x);
  const y = useNoteDrag((s) => s.y);
  const over = useNoteDrag((s) => s.over);
  const overEditor = useNoteDrag((s) => s.overEditor);
  if (!path) return null;
  const hint = overEditor
    ? t.dropLink
    : over === null
      ? null
      : t.dropInto(over ? nameOf(over) : t.root);
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 flex max-w-[300px] items-center gap-1.5 rounded-md border border-navy-800 bg-navy-900/95 px-2 py-1 text-body text-ice shadow-overlay"
      style={{ left: x + 12, top: y + 10 }}
    >
      {isDir ? <FolderIcon name={nameOf(path)} open={false} /> : <FileIcon name={nameOf(path)} />}
      <span className="truncate">{isDir ? nameOf(path) : noteTitle(path)}</span>
      {hint && <span className="flex-none text-caption text-electric-400">{hint}</span>}
    </div>
  );
}

/** Campo para renombrar en el lugar. Enter confirma, Esc cancela, salir del campo confirma. */
function RenameField({ node }: { node: NoteNode }) {
  const t = useT().notes;
  const initial = node.isDir ? node.name : noteTitle(node.path);
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = async () => {
    if (done.current) return;
    done.current = true;
    const ok = await useNotesStore.getState().rename(node.path, value);
    if (!ok) {
      done.current = false;
      ref.current?.focus();
    }
  };
  const cancel = () => {
    done.current = true;
    useNotesStore.getState().startRename(null);
  };

  return (
    <input
      ref={ref}
      aria-label={t.nameField(initial)}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          void commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      }}
      onBlur={() => {
        // Si el nombre no sirvió y el foco se fue a otro lado, se deja como estaba.
        if (!done.current) void commit().then(() => done.current || cancel());
      }}
      className="relative z-[1] h-[20px] min-w-0 flex-1 rounded border border-electric-400 bg-navy-950 px-1 text-body text-ice outline-none"
    />
  );
}

type MenuItem = { label: string; keys?: string; danger?: boolean; action: () => void } | "sep";

/** Menú del clic derecho: sobre una nota, una carpeta o el fondo del árbol. */
function ContextMenu({
  menu,
  vault,
  onClose,
  onTrash,
}: {
  menu: Menu;
  vault: string;
  onClose: () => void;
  onTrash: (node: NoteNode) => void;
}) {
  const t = useT().notes;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const pinned = useSettingsStore((s) => s.settings.notesPinned);
  const { node } = menu;
  const dir = node ? (node.isDir ? node.path : parentOf(node.path)) : "";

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

  const store = useNotesStore.getState;
  const reveal = (path: string) => () =>
    void revealPath(absolutePath(vault, path)).catch((e: unknown) =>
      showToast(t.failed(String(e))),
    );
  const items: MenuItem[] = [];
  if (node && !node.isDir) {
    const link = `[[${store().resolver.shortest(node.path)}]]`;
    items.push(
      { label: t.open, action: () => void store().openNote(node.path) },
      {
        label: pinned.includes(node.path) ? t.unpin : t.pin,
        action: () => store().togglePin(node.path),
      },
      { label: t.duplicate, action: () => void store().duplicate(node.path) },
      "sep",
      { label: t.copyLink, action: () => copy(link, t.copied(link)) },
      {
        label: t.copyPath,
        action: () => copy(absolutePath(vault, node.path), t.copied(node.path)),
      },
      { label: t.reveal(isMac), action: reveal(node.path) },
      "sep",
    );
  } else {
    items.push(
      { label: t.newNote, action: () => void store().createNote(dir) },
      { label: t.newFolder, action: () => void store().createFolder(dir) },
      "sep",
      { label: t.reveal(isMac), action: reveal(dir) },
    );
    if (node) items.push("sep");
  }
  if (node) {
    items.push(
      { label: t.rename, keys: "F2", action: () => store().startRename(node.path) },
      { label: t.trash, keys: trashKeys(t.deleteKey), danger: true, action: () => onTrash(node) },
    );
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t.menu(node ? nameOf(node.path) : t.title)}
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
      className="fixed z-50 min-w-[210px] rounded-lg border border-navy-800 bg-navy-900 p-1 shadow-overlay"
      style={pos}
    >
      {items.map((item, i) =>
        item === "sep" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: los separadores no cambian de orden.
          <hr key={`sep-${i}`} className="mx-1 my-1 border-0 border-navy-800 border-t" />
        ) : (
          <MenuButton
            key={item.label}
            danger={item.danger}
            keys={item.keys}
            onClick={() => {
              onClose();
              item.action();
            }}
          >
            {item.label}
          </MenuButton>
        ),
      )}
    </div>
  );
}

function MenuButton({
  danger,
  keys,
  onClick,
  children,
}: {
  danger?: boolean;
  keys?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center justify-between gap-6 rounded-md border-0 bg-transparent px-2.5 py-1.5 text-left text-body focus-visible:outline-none ${
        danger
          ? "text-ice/85 hover:bg-err/15 hover:text-err focus:bg-err/15 focus:text-err"
          : "text-ice/85 hover:bg-navy-800 hover:text-ice focus:bg-navy-800 focus:text-ice"
      }`}
    >
      {children}
      {keys && <span className="text-caption text-ice/60">{keys}</span>}
    </button>
  );
}

/** Confirma antes de mandar algo a la papelera. */
function TrashDialog({ node, onClose }: { node: NoteNode; onClose: () => void }) {
  const t = useT().notes;
  const ref = useRef<HTMLDialogElement>(null);
  const name = node.isDir ? node.name : noteTitle(node.path);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={t.trashConfirm(name)}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[min(420px,90vw)] rounded-xl border border-navy-800 bg-navy-950 p-5 text-ice shadow-overlay backdrop:bg-navy-975/70 open:starting:scale-[0.98] open:starting:opacity-0 transition-[opacity,scale] duration-150 motion-reduce:transition-none"
    >
      <h2 className="m-0 font-semibold text-base">{t.trashConfirm(name)}</h2>
      <p className="mt-2 mb-0 text-body text-ice/60">
        {node.isDir ? t.trashFolderHint(node.count) : t.trashNoteHint}
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => ref.current?.close()}>
          {t.cancel}
        </Button>
        <button
          type="button"
          // biome-ignore lint/a11y/noAutofocus: el diálogo de confirmar lleva el foco a su acción.
          autoFocus
          className="cursor-pointer rounded-md border-0 bg-err px-3 py-1.5 font-medium text-body text-white transition-colors hover:bg-err/85 focus-visible:outline-2 focus-visible:outline-electric-400"
          onClick={() => {
            ref.current?.close();
            void useNotesStore.getState().trash(node.path);
          }}
        >
          {t.trash}
        </button>
      </div>
    </dialog>
  );
}
