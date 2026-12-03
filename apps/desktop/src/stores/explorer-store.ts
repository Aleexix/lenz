import { create } from "zustand";
import { buildGitIndex, type GitIndex } from "@/explorer/git-index";
import { baseName, dirName, isInside, joinPath, newEntryParts, rebasePath } from "@/explorer/paths";
import { t } from "@/i18n/i18n";
import {
  createEntry,
  type DirEntry,
  fileModified,
  gitStatus,
  listDir,
  pickFolder,
  readFile,
  renameEntry,
  trashEntry,
  writeFile,
} from "@/lib/ipc";
import { addProject } from "@/projects/project-actions";
import { EDITOR_FONT } from "@/settings/persistence";
import { useSettingsStore } from "./settings-store";

/** Un archivo abierto en el editor. */
export type OpenFile = {
  path: string;
  name: string;
  /** Texto actual en el editor (`null` si no se puede abrir como texto). */
  text: string | null;
  /** Texto guardado en disco: si difiere de `text`, hay cambios sin guardar. */
  savedText: string | null;
  /** Por qué no se abre como texto (binario, muy grande). */
  reason: string | null;
  /** Fecha de modificación en disco cuando se leyó o guardó (ms Unix). */
  modified: number;
  /** Cambió en disco mientras había cambios sin guardar: hay que decidir qué hacer. */
  conflict: boolean;
  /** No se pudo guardar (permisos, disco…): el motivo, hasta el próximo intento. */
  saveError: string | null;
  /** Ver un SVG como código en vez de como imagen. */
  svgAsCode: boolean;
};

type DirState = DirEntry[] | "loading" | { error: string };

/** Lo que cada proyecto recuerda del explorador y del editor. */
type ProjectView = {
  files: OpenFile[];
  activePath: string | null;
  expanded: Record<string, boolean>;
};

const pick = (s: ProjectView): ProjectView => ({
  files: s.files,
  activePath: s.activePath,
  expanded: s.expanded,
});

/** Qué muestra la barra lateral de la vista Terminal. */
export type SidebarView = "files" | "git";

type ExplorerState = {
  explorerOpen: boolean;
  /** Lo que muestra la barra lateral cuando está abierta: el explorador o el panel de git. */
  sidebar: SidebarView;
  /** Contenido de cada carpeta desplegada (por ruta). */
  dirs: Record<string, DirState>;
  expanded: Record<string, boolean>;
  files: OpenFile[];
  activePath: string | null;
  /** Archivos abiertos y árbol de los otros proyectos, para volver a ellos como estaban. */
  byProject: Record<string, ProjectView>;
  /** Fracción del ancho para el editor cuando se ve junto a las terminales. */
  editorRatio: number;
  error: string | null;
  /** Cambios de git de la carpeta abierta (letras M, U, A… del explorador); `null` si no es un repo. */
  git: GitIndex | null;
  /** Lo último que se tocó en el árbol: ahí (o en su carpeta) se crean los archivos nuevos. */
  selection: { path: string; dir: boolean } | null;
  /** Archivo o carpeta que se está creando: la fila con el nombre por escribir. */
  draft: { parent: string; dir: boolean; error: string | null } | null;
  /** Archivo o carpeta al que se le está cambiando el nombre (con el motivo si falló). */
  renaming: { path: string; error: string | null } | null;

  chooseRoot: () => Promise<void>;
  /**
   * Cambia al proyecto `to` (carpeta `root`): guarda los archivos abiertos y el árbol del
   * proyecto `from`, y trae los de `to` como quedaron (con sus cambios sin guardar).
   */
  openProject: (from: string, to: string, root: string | null) => void;
  /** Abre o cierra el explorador de archivos. */
  toggleExplorer: () => void;
  /** Muestra esa vista en la barra lateral; si ya se estaba viendo, la cierra. */
  showSidebar: (view: SidebarView) => void;
  toggleDir: (path: string) => Promise<void>;
  refreshDir: (path: string) => Promise<void>;
  openFile: (path: string) => Promise<void>;
  closeFile: (path: string) => void;
  setActive: (path: string) => void;
  editText: (path: string, text: string) => void;
  toggleSvgCode: (path: string) => void;
  save: (path: string) => Promise<void>;
  /** Mira si el archivo cambió en disco (p. ej. lo editó un agente) y lo recarga. */
  checkDisk: (path: string) => Promise<void>;
  /** Resuelve un conflicto: `true` recarga desde disco, `false` se queda con lo editado. */
  resolveConflict: (path: string, reload: boolean) => Promise<void>;
  setEditorRatio: (ratio: number) => void;
  /** `+1` acercar, `-1` alejar, `0` tamaño normal. */
  zoom: (step: 1 | -1 | 0) => void;
  toggleWrap: () => void;
  /** Vuelve a leer las carpetas abiertas (para ver archivos nuevos o borrados). */
  refreshExpanded: () => Promise<void>;
  /** Vuelve a preguntar a git qué archivos cambiaron. */
  refreshGit: () => Promise<void>;
  /**
   * Empieza a crear un archivo o carpeta en `parent` (por defecto, la carpeta de lo último que
   * se tocó, o la raíz): abre esa carpeta y muestra la fila para escribir el nombre.
   */
  startDraft: (dir: boolean, parent?: string) => Promise<void>;
  /** Crea lo que se escribió. `false` si no se pudo (el motivo queda en `draft.error`). */
  commitDraft: (name: string) => Promise<boolean>;
  cancelDraft: () => void;
  startRename: (path: string) => void;
  /** Cambia el nombre. `false` si no se pudo (el motivo queda en `renaming.error`). */
  commitRename: (name: string) => Promise<boolean>;
  cancelRename: () => void;
  /** Manda a la papelera; cierra lo que estuviera abierto de ahí. `false` si falló. */
  trash: (path: string) => Promise<boolean>;
};

/** Carpeta abierta en el explorador (se guarda en los ajustes del daemon). */
export const useExplorerRoot = () => useSettingsStore((s) => s.settings.explorerRoot);
const currentRoot = () => useSettingsStore.getState().settings.explorerRoot;

/** ¿Cambió el contenido de una carpeta? (para no redibujar el árbol si no hace falta). */
const sameEntries = (a: DirState | undefined, b: DirEntry[]): boolean =>
  Array.isArray(a) &&
  a.length === b.length &&
  a.every((e, i) => e.name === b[i]?.name && e.isDir === b[i]?.isDir && e.size === b[i]?.size);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const patchFile = (files: OpenFile[], path: string, data: Partial<OpenFile>) =>
  files.map((f) => (f.path === path ? { ...f, ...data } : f));

export const isDirty = (f: OpenFile) => f.text !== f.savedText;

/**
 * Explorador y editor. Es una copia: el disco lo maneja el daemon (lectura, escritura y la
 * protección contra pisar cambios de un agente).
 */
export const useExplorerStore = create<ExplorerState>((set, get) => ({
  explorerOpen: false,
  sidebar: "files",
  dirs: {},
  expanded: {},
  files: [],
  activePath: null,
  byProject: {},
  editorRatio: 0.5,
  error: null,
  git: null,
  selection: null,
  draft: null,
  renaming: null,

  chooseRoot: async () => {
    try {
      const picked = await pickFolder(t().explorer.openFolder);
      if (!picked) return;
      // Cada carpeta que se abre es un proyecto (o vuelve al que ya la tiene).
      addProject(picked);
    } catch (error) {
      set({ error: message(error) });
    }
  },

  openProject: (from, to, root) => {
    useSettingsStore.getState().update({ explorerRoot: root });
    set((s) => {
      const saved = { ...s.byProject, [from]: pick(s) };
      const next = saved[to] ?? { files: [], activePath: null, expanded: {} };
      return {
        byProject: saved,
        files: next.files,
        activePath: next.activePath,
        // La raíz siempre abierta; lo demás, como lo dejó el usuario.
        expanded: root ? { ...next.expanded, [root]: true } : {},
        dirs: {},
        git: null,
        explorerOpen: root !== null || s.explorerOpen,
      };
    });
    if (root) {
      // Las carpetas abiertas se vuelven a leer (pudieron cambiar mientras no se veían).
      for (const [path, open] of Object.entries(get().expanded)) {
        if (open) void get().refreshDir(path);
      }
      void get().refreshGit();
    }
  },

  toggleExplorer: () => get().showSidebar("files"),

  showSidebar: (view) =>
    set((s) =>
      s.explorerOpen && s.sidebar === view
        ? { explorerOpen: false }
        : { explorerOpen: true, sidebar: view },
    ),

  toggleDir: async (path) => {
    const open = !get().expanded[path];
    set((s) => ({ expanded: { ...s.expanded, [path]: open }, selection: { path, dir: true } }));
    if (open && !Array.isArray(get().dirs[path])) await get().refreshDir(path);
  },

  refreshDir: async (path) => {
    set((s) => ({ dirs: { ...s.dirs, [path]: s.dirs[path] ?? "loading" } }));
    try {
      const entries = await listDir(path);
      if (sameEntries(get().dirs[path], entries)) return;
      set((s) => ({ dirs: { ...s.dirs, [path]: entries } }));
    } catch (error) {
      set((s) => ({ dirs: { ...s.dirs, [path]: { error: message(error) } } }));
    }
  },

  openFile: async (path) => {
    set({ selection: { path, dir: false } });
    if (get().files.some((f) => f.path === path)) {
      set({ activePath: path });
      return;
    }
    try {
      const file = await readFile(path);
      const opened: OpenFile = {
        path,
        name: baseName(path),
        text: file.text,
        savedText: file.text,
        reason: file.reason,
        modified: file.modified,
        conflict: false,
        saveError: null,
        svgAsCode: false,
      };
      set((s) => ({ files: [...s.files, opened], activePath: path, error: null }));
    } catch (error) {
      set({ error: message(error) });
    }
  },

  closeFile: (path) =>
    set((s) => {
      const index = s.files.findIndex((f) => f.path === path);
      const files = s.files.filter((f) => f.path !== path);
      const activePath =
        s.activePath === path
          ? (files[index]?.path ?? files[index - 1]?.path ?? null)
          : s.activePath;
      return { files, activePath };
    }),

  startDraft: async (dir, parent) => {
    const root = currentRoot();
    if (!root) return;
    const { selection } = get();
    const target =
      parent ?? (selection ? (selection.dir ? selection.path : dirName(selection.path)) : root);
    set((s) => ({
      expanded: { ...s.expanded, [target]: true },
      draft: { parent: target, dir, error: null },
    }));
    if (!Array.isArray(get().dirs[target])) await get().refreshDir(target);
  },

  commitDraft: async (name) => {
    const draft = get().draft;
    if (!draft) return true;
    const parts = newEntryParts(name);
    const m = t().explorer.create;
    if (!parts) {
      set({ draft: { ...draft, error: name.trim() ? m.invalid : null } });
      return !name.trim();
    }
    // Las carpetas del camino (`src/util.ts` → `src`) se crean si faltan; la última no puede
    // existir ya.
    let path = draft.parent;
    try {
      for (const [i, part] of parts.entries()) {
        path = joinPath(path, part);
        const last = i === parts.length - 1;
        if (last) await createEntry(path, draft.dir);
        else await createEntry(path, true).catch(() => {});
      }
    } catch {
      set({ draft: { ...draft, error: m.failed(parts[parts.length - 1] ?? name) } });
      return false;
    }
    // Se ve dónde quedó: se abren las carpetas del camino.
    const opened = [draft.parent];
    for (const part of parts.slice(0, draft.dir ? parts.length : -1)) {
      opened.push(joinPath(opened[opened.length - 1] ?? draft.parent, part));
    }
    set((s) => ({
      draft: null,
      expanded: { ...s.expanded, ...Object.fromEntries(opened.map((d) => [d, true])) },
      selection: { path, dir: draft.dir },
    }));
    await Promise.all([...opened.map((d) => get().refreshDir(d)), get().refreshGit()]);
    if (!draft.dir) await get().openFile(path);
    return true;
  },

  cancelDraft: () => set({ draft: null }),

  startRename: (path) => set({ renaming: { path, error: null }, draft: null }),

  commitRename: async (name) => {
    const renaming = get().renaming;
    if (!renaming) return true;
    const from = renaming.path;
    const m = t().explorer.create;
    const parts = newEntryParts(name);
    // Un solo nombre: para moverlo a otra carpeta no es esto.
    const newName = parts?.length === 1 ? parts[0] : undefined;
    if (!newName) {
      set({ renaming: { path: from, error: m.invalid } });
      return false;
    }
    if (newName === baseName(from)) {
      set({ renaming: null });
      return true;
    }
    const to = joinPath(dirName(from), newName);
    try {
      await renameEntry(from, to);
    } catch {
      set({ renaming: { path: from, error: m.renameFailed(newName) } });
      return false;
    }
    // Lo abierto de ahí sigue abierto con la ruta nueva (también lo de adentro de una carpeta).
    set((s) => ({
      renaming: null,
      files: s.files.map((f) =>
        isInside(f.path, from)
          ? {
              ...f,
              path: rebasePath(f.path, from, to),
              name: baseName(rebasePath(f.path, from, to)),
            }
          : f,
      ),
      activePath: s.activePath && rebasePath(s.activePath, from, to),
      expanded: Object.fromEntries(
        Object.entries(s.expanded).map(([k, v]) => [rebasePath(k, from, to), v]),
      ),
      dirs: Object.fromEntries(Object.entries(s.dirs).filter(([k]) => !isInside(k, from))),
      selection: s.selection && { ...s.selection, path: rebasePath(s.selection.path, from, to) },
    }));
    await Promise.all([get().refreshDir(dirName(from)), get().refreshGit()]);
    if (get().expanded[to]) await get().refreshDir(to);
    return true;
  },

  cancelRename: () => set({ renaming: null }),

  trash: async (path) => {
    try {
      await trashEntry(path);
    } catch (error) {
      set({ error: t().explorer.create.trashFailed(baseName(path), message(error)) });
      return false;
    }
    set((s) => {
      const files = s.files.filter((f) => !isInside(f.path, path));
      const activePath =
        s.activePath && isInside(s.activePath, path) ? (files[0]?.path ?? null) : s.activePath;
      return {
        files,
        activePath,
        error: null,
        dirs: Object.fromEntries(Object.entries(s.dirs).filter(([k]) => !isInside(k, path))),
        expanded: Object.fromEntries(
          Object.entries(s.expanded).filter(([k]) => !isInside(k, path)),
        ),
        selection: s.selection && isInside(s.selection.path, path) ? null : s.selection,
      };
    });
    await Promise.all([get().refreshDir(dirName(path)), get().refreshGit()]);
    return true;
  },

  setActive: (path) => set({ activePath: path }),

  editText: (path, text) => set((s) => ({ files: patchFile(s.files, path, { text }) })),

  toggleSvgCode: (path) =>
    set((s) => ({
      files: s.files.map((f) => (f.path === path ? { ...f, svgAsCode: !f.svgAsCode } : f)),
    })),

  save: async (path) => {
    const file = get().files.find((f) => f.path === path);
    if (!file || file.text === null) return;
    const text = file.text;
    try {
      const result = await writeFile(path, text, file.modified);
      if (result.kind === "conflict") {
        // Lo cambió alguien más (p. ej. un agente): no se pisó, hay que decidir.
        set((s) => ({ files: patchFile(s.files, path, { conflict: true, saveError: null }) }));
        return;
      }
      set((s) => ({
        files: patchFile(s.files, path, {
          savedText: text,
          modified: result.modified ?? file.modified,
          conflict: false,
          saveError: null,
        }),
      }));
      void get().refreshGit();
    } catch (error) {
      // Permisos, disco lleno…: no es un conflicto, y los cambios siguen en el editor.
      set((s) => ({ files: patchFile(s.files, path, { saveError: message(error) }) }));
    }
  },

  checkDisk: async (path) => {
    const file = get().files.find((f) => f.path === path);
    if (!file || file.conflict) return;
    let modified: number | null;
    try {
      modified = await fileModified(path);
    } catch {
      return;
    }
    if (modified === null || modified === file.modified) return;
    if (isDirty(file)) {
      set((s) => ({ files: patchFile(s.files, path, { conflict: true }) }));
      return;
    }
    // Sin cambios propios: se recarga en silencio con lo que dejó el agente.
    try {
      const fresh = await readFile(path);
      set((s) => ({
        files: patchFile(s.files, path, {
          text: fresh.text,
          savedText: fresh.text,
          reason: fresh.reason,
          modified: fresh.modified,
        }),
      }));
    } catch {
      // Se reintenta en la próxima revisión.
    }
  },

  resolveConflict: async (path, reload) => {
    if (!reload) {
      // Quedarse con lo editado: la próxima vez que se guarde, se pisa lo del disco.
      const modified = await fileModified(path).catch(() => null);
      set((s) => ({
        files: patchFile(s.files, path, { conflict: false, ...(modified ? { modified } : {}) }),
      }));
      return;
    }
    try {
      const fresh = await readFile(path);
      set((s) => ({
        files: patchFile(s.files, path, {
          text: fresh.text,
          savedText: fresh.text,
          reason: fresh.reason,
          modified: fresh.modified,
          conflict: false,
          saveError: null,
        }),
      }));
    } catch (error) {
      set({ error: message(error) });
    }
  },

  setEditorRatio: (ratio) => set({ editorRatio: Math.min(0.8, Math.max(0.2, ratio)) }),

  zoom: (step) => {
    const { settings, update } = useSettingsStore.getState();
    const next =
      step === 0
        ? EDITOR_FONT.normal
        : Math.min(EDITOR_FONT.max, Math.max(EDITOR_FONT.min, settings.editorFontSize + step));
    update({ editorFontSize: next });
  },

  toggleWrap: () => {
    const { settings, update } = useSettingsStore.getState();
    update({ editorWrap: !settings.editorWrap });
  },

  refreshExpanded: async () => {
    const { expanded, dirs } = get();
    const open = Object.entries(expanded)
      .filter(([path, isOpen]) => isOpen && Array.isArray(dirs[path]))
      .map(([path]) => path);
    await Promise.all([...open.map((path) => get().refreshDir(path)), get().refreshGit()]);
  },

  refreshGit: async () => {
    const root = currentRoot();
    if (!root) return;
    try {
      const status = await gitStatus(root);
      // Si mientras tanto se eligió otra carpeta, esta respuesta ya no sirve.
      if (currentRoot() !== root) return;
      set({ git: status ? buildGitIndex(status) : null });
    } catch {
      // Sin daemon o git falló: se reintenta en la próxima actualización.
    }
  },
}));

/** Abre el explorador en la carpeta guardada (al cargar los ajustes, o si cambia). */
export function restoreExplorerRoot() {
  const root = currentRoot();
  const { dirs, refreshDir, refreshGit } = useExplorerStore.getState();
  if (!root || dirs[root]) return;
  useExplorerStore.setState((s) => ({ expanded: { ...s.expanded, [root]: true } }));
  void refreshDir(root);
  void refreshGit();
}
