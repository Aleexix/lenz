import { create } from "zustand";
import { baseName } from "@/explorer/paths";
import { t } from "@/i18n/i18n";
import { type DirEntry, fileModified, listDir, pickFolder, readFile, writeFile } from "@/lib/ipc";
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

type ExplorerState = {
  explorerOpen: boolean;
  /** Contenido de cada carpeta desplegada (por ruta). */
  dirs: Record<string, DirState>;
  expanded: Record<string, boolean>;
  files: OpenFile[];
  activePath: string | null;
  /** Fracción del ancho para el editor cuando se ve junto a las terminales. */
  editorRatio: number;
  error: string | null;

  chooseRoot: () => Promise<void>;
  setRoot: (root: string | null) => void;
  toggleExplorer: () => void;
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
  dirs: {},
  expanded: {},
  files: [],
  activePath: null,
  editorRatio: 0.5,
  error: null,

  chooseRoot: async () => {
    try {
      const picked = await pickFolder(t().explorer.openFolder);
      if (picked) get().setRoot(picked);
    } catch (error) {
      set({ error: message(error) });
    }
  },

  setRoot: (root) => {
    useSettingsStore.getState().update({ explorerRoot: root });
    set({ dirs: {}, expanded: root ? { [root]: true } : {}, explorerOpen: root !== null });
    if (root) void get().refreshDir(root);
  },

  toggleExplorer: () => set((s) => ({ explorerOpen: !s.explorerOpen })),

  toggleDir: async (path) => {
    const open = !get().expanded[path];
    set((s) => ({ expanded: { ...s.expanded, [path]: open } }));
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
    await Promise.all(open.map((path) => get().refreshDir(path)));
  },
}));

/** Abre el explorador en la carpeta guardada (al cargar los ajustes, o si cambia). */
export function restoreExplorerRoot() {
  const root = currentRoot();
  const { dirs, refreshDir } = useExplorerStore.getState();
  if (!root || dirs[root]) return;
  useExplorerStore.setState((s) => ({ expanded: { ...s.expanded, [root]: true } }));
  void refreshDir(root);
}
