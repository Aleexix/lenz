import { create } from "zustand";
import { baseName } from "@/explorer/paths";
import { t } from "@/i18n/i18n";
import {
  createEntry,
  fileModified,
  hasBackend,
  listDir,
  listNotes,
  type NoteEntry,
  type NoteLink,
  noteLinks,
  pickFolder,
  readFile,
  renameEntry,
  trashEntry,
  watchNotes,
  writeFile,
} from "@/lib/ipc";
import { setFrontmatterProperty } from "@/notes/frontmatter";
import { LinkResolver, rewriteLinks } from "@/notes/note-links";
import {
  absolutePath,
  cleanName,
  isInside,
  joinRelative,
  nameOf,
  noteFileName,
  noteTitle,
  parentOf,
  replacePrefix,
  uniqueName,
} from "@/notes/note-paths";
import { MAX_NOTE_TABS, MAX_PINNED_NOTES } from "@/settings/persistence";
import { useSettingsStore } from "./settings-store";
import { showToast } from "./toast-store";

/** Tiempo sin escribir tras el cual una nota se guarda sola. */
export const AUTOSAVE_MS = 700;

/** Una nota abierta en una pestaña. */
export type OpenNote = {
  /** Fijo mientras la pestaña viva (aunque se renombre): el editor guarda su estado con él. */
  id: string;
  /** Ruta relativa a la bóveda, con `/`. */
  path: string;
  /** Texto en el editor. `null` mientras se lee, o si no se puede abrir (`reason`). */
  text: string | null;
  /** Texto en disco: si difiere de `text`, hay cambios sin guardar. */
  savedText: string | null;
  reason: string | null;
  /** Fecha de modificación en disco al leerla o guardarla (ms Unix). */
  modified: number | null;
  /** Cambió en disco (Obsidian, un agente…) mientras tenía cambios sin guardar. */
  conflict: boolean;
  /** Ya no está en disco: se borró o se movió desde afuera. */
  missing: boolean;
  saveError: string | null;
  saving: boolean;
};

type NotesState = {
  /** Bóveda cuyo contenido se está mostrando (la de los ajustes, cuando ya cargó). */
  vault: string | null;
  /** Notas y carpetas de la bóveda; `null` mientras se lee la primera vez. */
  entries: NoteEntry[] | null;
  error: string | null;
  expanded: Record<string, boolean>;
  notes: OpenNote[];
  active: string | null;
  /** Fila del árbol que se está renombrando. */
  renaming: string | null;
  /** Carpeta donde caen las notas nuevas (la última que se tocó en el árbol). */
  targetDir: string;
  /** Enlaces que salen de cada nota (los lee el daemon): para los entrantes y al renombrar. */
  links: Record<string, NoteLink[]>;
  /** Categoría de cada nota (`categoria:` en su frontmatter), solo las que tienen. */
  categories: Record<string, string>;
  /** Cuadrante del grafo de cada nota (`zona:` en su frontmatter), solo las que tienen. */
  zones: Record<string, string>;
  /** Resuelve `[[enlaces]]` contra las notas de la bóveda (se rehace cuando cambia el árbol). */
  resolver: LinkResolver;
  /** El buscador rápido (Mod+O) está abierto. */
  quickOpen: boolean;
  /** El grafo de la bóveda (Mod+G) tapa la nota. */
  graphOpen: boolean;
  /** El grafo tiene su pestaña abierta (aunque se esté viendo una nota). */
  graphTab: boolean;
  /** Cambia cada vez que se pide mostrar una nota en el árbol (para llevarla a la vista). */
  revealed: { path: string; at: number } | null;

  /** Lee la bóveda de los ajustes (o se vacía si no hay) y reabre sus pestañas. */
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Vuelve a leer los enlaces de esas notas (o de todas). */
  /** Relee los enlaces (de todas, o de `paths`). Devuelve `true` si alguna pedida ya no existe. */
  refreshLinks: (paths?: string[]) => Promise<boolean>;
  chooseVault: () => Promise<void>;
  /** Crea una carpeta «Notas» nueva dentro de la que se elija y la usa como bóveda. */
  createVault: () => Promise<void>;
  toggleDir: (path: string) => void;
  collapseAll: () => void;
  setTargetDir: (dir: string) => void;
  /** Despliega las carpetas de la nota y la lleva a la vista en el árbol. */
  reveal: (path: string) => void;
  openNote: (path: string) => Promise<void>;
  closeNote: (path: string) => Promise<void>;
  setActive: (path: string) => void;
  editText: (path: string, text: string) => void;
  save: (path: string) => Promise<void>;
  /** Escribe `zona: <nombre>` en el frontmatter de la nota, o la quita con `null`. */
  setNoteZone: (path: string, zone: string | null) => Promise<void>;
  /** Mira si la nota cambió en disco y la recarga (o avisa, si tiene cambios sin guardar). */
  checkDisk: (path: string) => Promise<void>;
  /** `true` usa lo del disco; `false` se queda con lo editado (y lo guarda). */
  resolveConflict: (path: string, useDisk: boolean) => Promise<void>;
  /** Avisos del daemon: algo cambió en la bóveda. */
  changed: (paths: string[]) => void;
  createNote: (dir?: string) => Promise<void>;
  createFolder: (dir?: string) => Promise<void>;
  startRename: (path: string | null) => void;
  /** Renombra una nota o carpeta, arreglando los enlaces; `false` si no se pudo. */
  rename: (path: string, name: string) => Promise<boolean>;
  /** Mueve una nota o carpeta a otra carpeta (`""` es la raíz), arreglando los enlaces. */
  move: (path: string, dir: string) => Promise<boolean>;
  /** Copia una nota al lado («Nombre 1.md») y la abre. */
  duplicate: (path: string) => Promise<void>;
  trash: (path: string) => Promise<void>;
  togglePin: (path: string) => void;
  /** Abre la nota a la que lleva un `[[enlace]]` escrito en `source`; si no existe, la crea. */
  openLink: (target: string, source: string) => Promise<void>;
  /** Abre la nota con ese nombre, o la crea en la carpeta de las notas nuevas. */
  openOrCreate: (title: string) => Promise<void>;
  setQuickOpen: (open: boolean) => void;
  /** Abre la pestaña del grafo y la muestra (`true`), o vuelve a la nota sin cerrarla (`false`). */
  setGraphOpen: (open: boolean) => void;
  /** Cierra la pestaña del grafo. */
  closeGraph: () => void;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const patch = (notes: OpenNote[], path: string, data: Partial<OpenNote>) =>
  notes.map((n) => (n.path === path ? { ...n, ...data } : n));

export const isDirty = (n: OpenNote) => n.text !== null && n.text !== n.savedText;

const currentVault = () => useSettingsStore.getState().settings.notesVault;

/** Guardados automáticos pendientes, por id de nota. */
const timers = new Map<string, number>();
const cancelAutosave = (id: string) => {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
};

let nextId = 1;

const blankNote = (path: string): OpenNote => ({
  id: `n${nextId++}`,
  path,
  text: null,
  savedText: null,
  reason: null,
  modified: null,
  conflict: false,
  missing: false,
  saveError: null,
  saving: false,
});

const notePaths = (entries: NoteEntry[] | null) =>
  (entries ?? []).filter((e) => !e.isDir).map((e) => e.path);

/** Las carpetas que hay que desplegar para ver `path`. */
const parentsOpen = (path: string, expanded: Record<string, boolean>) => {
  const next = { ...expanded };
  for (let dir = parentOf(path); dir; dir = parentOf(dir)) next[dir] = true;
  return next;
};

/**
 * Vista Notas. Es una copia: el disco lo maneja el daemon (leer, guardar sin pisar cambios de
 * afuera, crear, renombrar, papelera, enlaces) y él avisa cuando algo cambia en la bóveda.
 */
export const useNotesStore = create<NotesState>((set, get) => {
  /** Ruta absoluta en la bóveda que se está mostrando. */
  const abs = (relative: string) => absolutePath(get().vault ?? "", relative);
  const find = (path: string) => get().notes.find((n) => n.path === path);
  const takenPaths = () => (get().entries ?? []).map((e) => e.path);

  const fail = (error: unknown) => showToast(t().notes.failed(message(error)));

  /** El árbol y, con él, el resolvedor de enlaces. */
  /** Guarda en los ajustes si la pestaña del grafo está abierta (para volver así al abrir). */
  const rememberGraphTab = (tab: boolean) => {
    const { settings, update } = useSettingsStore.getState();
    if (settings.notesGraph.tab !== tab) update({ notesGraph: { ...settings.notesGraph, tab } });
  };

  /** Relee el árbol un rato después, una sola vez aunque lleguen muchos avisos seguidos. */
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  const laterRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void get().refresh();
    }, 1500);
  };

  const setEntries = (entries: NoteEntry[] | null) =>
    set({ entries, resolver: new LinkResolver(notePaths(entries)) });

  /** Las pestañas abiertas se recuerdan en los ajustes (para volver a ellas al abrir Lenz). */
  const remember = () => {
    const { notes, active, vault } = get();
    if (!vault || vault !== currentVault()) return;
    const { settings, update } = useSettingsStore.getState();
    const notesTabs = notes.map((n) => n.path).slice(0, MAX_NOTE_TABS);
    const same =
      settings.notesActive === active &&
      settings.notesTabs.length === notesTabs.length &&
      settings.notesTabs.every((p, i) => p === notesTabs[i]);
    if (!same) update({ notesTabs, notesActive: active });
  };

  /** Las fijadas siguen a las notas que se mueven y se van con las que se borran. */
  /** Al renombrar o borrar: las fijadas del árbol y las notas soltadas en el grafo siguen. */
  const updatePinned = (map: (path: string) => string | null) => {
    const { settings, update } = useSettingsStore.getState();
    const next = settings.notesPinned.map(map).filter((p): p is string => p !== null);
    if (
      next.some((p, i) => p !== settings.notesPinned[i]) ||
      next.length !== settings.notesPinned.length
    )
      update({ notesPinned: next });
    const graph = settings.notesGraph;
    const pins: Record<string, [number, number]> = {};
    let changed = false;
    for (const [path, at] of Object.entries(graph.pins)) {
      const moved = map(path);
      if (moved !== path) changed = true;
      if (moved !== null) pins[moved] = at;
    }
    if (changed) update({ notesGraph: { ...graph, pins } });
  };

  const read = async (path: string) => {
    try {
      const file = await readFile(abs(path));
      set((s) => ({
        notes: patch(s.notes, path, {
          text: file.text,
          savedText: file.text,
          reason: file.reason,
          modified: file.modified,
          missing: false,
        }),
      }));
    } catch (error) {
      set((s) => ({ notes: patch(s.notes, path, { reason: message(error), missing: true }) }));
    }
  };

  const schedule = (note: OpenNote) => {
    cancelAutosave(note.id);
    timers.set(
      note.id,
      window.setTimeout(() => {
        timers.delete(note.id);
        // Por id: si se renombró mientras tanto, se guarda con la ruta nueva.
        const current = get().notes.find((n) => n.id === note.id);
        if (current) void get().save(current.path);
      }, AUTOSAVE_MS),
    );
  };

  /** Guarda ya lo que esté pendiente de las notas dentro de `dir` (antes de moverlas). */
  const flush = async (dir: string) => {
    const pending = get().notes.filter((n) => isInside(n.path, dir) && isDirty(n));
    for (const note of pending) {
      cancelAutosave(note.id);
      await get().save(note.path);
    }
  };

  /**
   * Mueve o renombra en disco y deja todo apuntando al lugar nuevo: pestañas, árbol, fijadas y
   * los enlaces de las otras notas (las abiertas se cambian en el editor; las demás, en disco).
   */
  const relocate = async (from: string, to: string): Promise<boolean> => {
    const before = get().resolver;
    const move = (p: string) => replacePrefix(p, from, to);
    const after = new LinkResolver(before.notes.map(move));
    const affected = new Set(before.notes.filter((p) => isInside(p, from)));
    const sources = Object.entries(get().links)
      .filter(([source, list]) =>
        list.some((link) => {
          const target = before.resolve(link, source);
          return (
            (target !== null && affected.has(target)) || (link.markdown && affected.has(source))
          );
        }),
      )
      .map(([source]) => source);
    try {
      await flush(from);
      await renameEntry(abs(from), abs(to));
    } catch (error) {
      fail(error);
      return false;
    }
    set((s) => ({
      renaming: null,
      notes: s.notes.map((n) => ({ ...n, path: move(n.path) })),
      active: s.active ? move(s.active) : null,
      targetDir: move(s.targetDir),
      expanded: Object.fromEntries(Object.entries(s.expanded).map(([k, v]) => [move(k), v])),
      links: Object.fromEntries(Object.entries(s.links).map(([k, v]) => [move(k), v])),
      categories: Object.fromEntries(Object.entries(s.categories).map(([k, v]) => [move(k), v])),
      zones: Object.fromEntries(Object.entries(s.zones).map(([k, v]) => [move(k), v])),
    }));
    setEntries(get().entries?.map((e) => ({ ...e, path: move(e.path) })) ?? null);
    updatePinned(move);
    remember();

    let links = 0;
    let changedNotes = 0;
    /** Notas que debían cambiar sus enlaces y no se pudo (cambiaron en disco o falló al guardar). */
    const skipped: string[] = [];
    for (const source of sources) {
      const now = move(source);
      const open = find(now);
      try {
        if (open && open.text !== null) {
          const result = rewriteLinks(open.text, source, now, before, after, move);
          if (!result.changed) continue;
          get().editText(now, result.text);
          links += result.changed;
          changedNotes += 1;
          continue;
        }
        const file = await readFile(abs(now));
        if (file.text === null) continue;
        const result = rewriteLinks(file.text, source, now, before, after, move);
        if (!result.changed) continue;
        const saved = await writeFile(abs(now), result.text, file.modified);
        if (saved.kind === "conflict") {
          skipped.push(now);
          continue;
        }
        links += result.changed;
        changedNotes += 1;
      } catch {
        // Esa nota se queda con el enlace viejo; las demás siguen (y se avisa al final).
        skipped.push(now);
      }
    }
    if (skipped.length > 0) showToast(t().notes.linksSkipped(skipped.map(noteTitle)));
    else if (links > 0) showToast(t().notes.linksUpdated(links, changedNotes));
    await get().refresh();
    void get().refreshLinks([...new Set([...sources.map(move), ...[...affected].map(move)])]);
    return true;
  };

  return {
    vault: null,
    entries: null,
    error: null,
    expanded: {},
    notes: [],
    active: null,
    renaming: null,
    targetDir: "",
    links: {},
    categories: {},
    zones: {},
    resolver: new LinkResolver([]),
    quickOpen: false,
    graphOpen: false,
    graphTab: false,
    revealed: null,

    load: async () => {
      const vault = currentVault();
      if (vault === get().vault && get().entries !== null) {
        // Ya estaba cargada (se volvió a la vista): se relee por si algo cambió mientras no se
        // veía (los avisos del daemon solo se escuchan con la vista abierta).
        await get().refresh();
        void get().refreshLinks();
        for (const note of get().notes) void get().checkDisk(note.path);
        return;
      }
      for (const id of timers.keys()) cancelAutosave(id);
      const { notesTabs, notesActive } = useSettingsStore.getState().settings;
      // Las pestañas guardadas son de esta bóveda solo si ya se estaba mostrando (al arrancar).
      const restore = vault !== null && get().vault === null;
      set({
        vault,
        error: null,
        expanded: {},
        notes: [],
        active: null,
        renaming: null,
        targetDir: "",
        links: {},
        categories: {},
        zones: {},
      });
      setEntries(null);
      if (!vault) {
        if (hasBackend()) void watchNotes(null).catch(() => {});
        return;
      }
      await get().refresh();
      void get().refreshLinks();
      if (!restore || get().vault !== vault) return;
      const known = new Set(takenPaths());
      const tabs = notesTabs.filter((p) => known.has(p));
      const active = notesActive && tabs.includes(notesActive) ? notesActive : (tabs[0] ?? null);
      const graph = useSettingsStore.getState().settings.notesGraph;
      set((s) => ({
        notes: tabs.map(blankNote),
        active,
        expanded: active ? parentsOpen(active, s.expanded) : s.expanded,
        graphTab: graph.tab && (graph.vault === null || graph.vault === vault),
      }));
      await Promise.all(tabs.map(read));
    },

    refresh: async () => {
      const vault = get().vault;
      if (!vault || !hasBackend()) return;
      try {
        // Pedirlo cada vez no cuesta (si ya la vigila, no hace nada) y así se recupera solo si
        // el daemon se reinició.
        await watchNotes(vault);
        const entries = await listNotes(vault);
        if (get().vault !== vault) return;
        setEntries(entries);
        set({ error: null });
      } catch (error) {
        if (get().vault !== vault) return;
        if (get().entries === null) setEntries([]);
        set({ error: message(error) });
      }
    },

    refreshLinks: async (paths) => {
      const vault = get().vault;
      if (!vault || !hasBackend()) return false;
      try {
        const found = await noteLinks(vault, paths ?? null);
        if (get().vault !== vault) return false;
        const gone = (paths?.length ?? 0) > found.length;
        set((s) => {
          const links = paths ? { ...s.links } : {};
          const categories = paths ? { ...s.categories } : {};
          const zones = paths ? { ...s.zones } : {};
          // Las pedidas que no vinieron ya no existen.
          for (const path of paths ?? []) {
            delete links[path];
            delete categories[path];
            delete zones[path];
          }
          for (const note of found) {
            links[note.path] = note.links;
            const category = note.category?.trim();
            if (category) categories[note.path] = category;
            const zone = note.zone?.trim();
            if (zone) zones[note.path] = zone;
          }
          return { links, categories, zones };
        });
        return gone;
      } catch {
        // Sin enlaces entrantes hasta el próximo aviso; no es grave.
        return false;
      }
    },

    chooseVault: async () => {
      try {
        const picked = await pickFolder(t().notes.chooseTitle);
        if (!picked) return;
        useSettingsStore
          .getState()
          .update({ notesVault: picked, notesTabs: [], notesActive: null, notesPinned: [] });
        await get().load();
      } catch (error) {
        fail(error);
      }
    },

    createVault: async () => {
      try {
        const parent = await pickFolder(t().notes.createTitle);
        if (!parent) return;
        const taken = (await listDir(parent)).map((e) => e.name);
        const name = uniqueName(taken, "", t().notes.defaultVault);
        const vault = absolutePath(parent, name);
        await createEntry(vault, true);
        useSettingsStore
          .getState()
          .update({ notesVault: vault, notesTabs: [], notesActive: null, notesPinned: [] });
        await get().load();
      } catch (error) {
        fail(error);
      }
    },

    toggleDir: (path) =>
      set((s) => ({ expanded: { ...s.expanded, [path]: !s.expanded[path] }, targetDir: path })),

    collapseAll: () => set({ expanded: {} }),

    setTargetDir: (targetDir) => set({ targetDir }),

    reveal: (path) =>
      set((s) => ({ expanded: parentsOpen(path, s.expanded), revealed: { path, at: Date.now() } })),

    openNote: async (path) => {
      set((s) => ({
        targetDir: parentOf(path),
        expanded: parentsOpen(path, s.expanded),
        graphOpen: false,
      }));
      if (find(path)) {
        get().setActive(path);
        return;
      }
      const note = blankNote(path);
      set((s) => {
        // Se abre al lado de la pestaña activa, como en un navegador.
        const at = s.notes.findIndex((n) => n.path === s.active);
        const notes = [...s.notes];
        notes.splice(at < 0 ? notes.length : at + 1, 0, note);
        return { notes, active: path };
      });
      remember();
      await read(path);
    },

    closeNote: async (path) => {
      const note = find(path);
      if (!note) return;
      if (isDirty(note) && !note.conflict && !note.missing) {
        cancelAutosave(note.id);
        await get().save(path);
        // No se pudo guardar (o cambió en disco): la pestaña queda para decidir qué hacer.
        const after = find(path);
        if (after && isDirty(after)) {
          get().setActive(path);
          return;
        }
      }
      cancelAutosave(note.id);
      set((s) => {
        const index = s.notes.findIndex((n) => n.path === path);
        const notes = s.notes.filter((n) => n.path !== path);
        const active =
          s.active === path ? (notes[index]?.path ?? notes[index - 1]?.path ?? null) : s.active;
        return { notes, active };
      });
      remember();
    },

    setActive: (path) => {
      // La que se deja de ver se guarda ya (no espera al temporizador).
      const leaving = find(get().active ?? "");
      if (leaving && leaving.path !== path && isDirty(leaving)) {
        cancelAutosave(leaving.id);
        void get().save(leaving.path);
      }
      set({ active: path, targetDir: parentOf(path), graphOpen: false });
      remember();
    },

    editText: (path, text) => {
      set((s) => ({ notes: patch(s.notes, path, { text }) }));
      const note = find(path);
      if (note && isDirty(note) && !note.conflict && !note.missing) schedule(note);
    },

    setNoteZone: async (path, zone) => {
      const write = (text: string) => setFrontmatterProperty(text, "zona", zone, ["zone"]);
      try {
        const open = find(path);
        if (open && open.text !== null) {
          // Abierta: se cambia en el editor (sigue el deshacer) y se guarda ya.
          const next = write(open.text);
          if (next !== open.text) {
            get().editText(path, next);
            await get().save(path);
          }
        } else {
          const file = await readFile(abs(path));
          if (file.text === null) return;
          const next = write(file.text);
          if (next !== file.text) {
            const saved = await writeFile(abs(path), next, file.modified);
            if (saved.kind === "conflict") return;
          }
        }
        // Se ve ya, sin esperar el aviso del daemon.
        set((s) => {
          const zones = { ...s.zones };
          if (zone) zones[path] = zone;
          else delete zones[path];
          return { zones };
        });
      } catch {
        // La nota queda sin la etiqueta; el grafo la sigue mostrando en su lugar.
      }
    },

    save: async (path) => {
      const note = find(path);
      if (!note || note.text === null || note.saving || note.conflict || note.missing) return;
      if (!isDirty(note)) return;
      const text = note.text;
      set((s) => ({ notes: patch(s.notes, path, { saving: true }) }));
      try {
        const result = await writeFile(abs(path), text, note.modified);
        const current = get().notes.find((n) => n.id === note.id);
        if (!current) return;
        if (result.kind === "conflict") {
          set((s) => ({
            notes: patch(s.notes, current.path, { saving: false, conflict: true, saveError: null }),
          }));
          return;
        }
        set((s) => ({
          notes: patch(s.notes, current.path, {
            savedText: text,
            modified: result.modified ?? current.modified,
            saving: false,
            saveError: null,
          }),
        }));
        // Se siguió escribiendo mientras se guardaba: queda otro guardado pendiente.
        const after = get().notes.find((n) => n.id === note.id);
        if (after && isDirty(after)) schedule(after);
      } catch (error) {
        set((s) => ({
          notes: s.notes.map((n) =>
            n.id === note.id ? { ...n, saving: false, saveError: message(error) } : n,
          ),
        }));
      }
    },

    checkDisk: async (path) => {
      const note = find(path);
      if (!note || note.saving || note.conflict || note.text === null) return;
      let modified: number | null;
      try {
        modified = await fileModified(abs(path));
      } catch {
        return;
      }
      if (modified === note.modified) return;
      if (modified === null) {
        set((s) => ({ notes: patch(s.notes, path, { missing: true }) }));
        return;
      }
      try {
        const fresh = await readFile(abs(path));
        const current = find(path);
        if (!current || current.saving) return;
        // Ya dice lo mismo que el editor (p. ej. el aviso de nuestro propio guardado).
        if (fresh.text === current.text) {
          set((s) => ({
            notes: patch(s.notes, path, {
              savedText: fresh.text,
              modified: fresh.modified,
              missing: false,
            }),
          }));
          return;
        }
        if (isDirty(current)) {
          cancelAutosave(current.id);
          set((s) => ({ notes: patch(s.notes, path, { conflict: true, missing: false }) }));
          return;
        }
        set((s) => ({
          notes: patch(s.notes, path, {
            text: fresh.text,
            savedText: fresh.text,
            reason: fresh.reason,
            modified: fresh.modified,
            missing: false,
          }),
        }));
      } catch {
        // Se reintenta en el próximo aviso.
      }
    },

    resolveConflict: async (path, useDisk) => {
      const note = find(path);
      if (!note) return;
      if (useDisk) {
        set((s) => ({ notes: patch(s.notes, path, { conflict: false, saveError: null }) }));
        try {
          const fresh = await readFile(abs(path));
          set((s) => ({
            notes: patch(s.notes, path, {
              text: fresh.text,
              savedText: fresh.text,
              reason: fresh.reason,
              modified: fresh.modified,
              missing: false,
            }),
          }));
        } catch (error) {
          fail(error);
        }
        return;
      }
      // Quedarse con lo editado: se guarda encima de lo del disco (o se vuelve a crear).
      const modified = await fileModified(abs(path)).catch(() => null);
      set((s) => ({ notes: patch(s.notes, path, { conflict: false, missing: false, modified }) }));
      await get().save(path);
    },

    changed: (paths) => {
      // Si solo cambió el contenido de notas que ya estaban (lo más común: el guardado
      // automático mientras se escribe), no hace falta recorrer toda la bóveda: alcanza con
      // releer sus enlaces. Si alguna es nueva o se borró, sí se relee el árbol.
      const known = new Set((get().entries ?? []).filter((e) => !e.isDir).map((e) => e.path));
      const onlyEdits = paths.length > 0 && paths.every((p) => known.has(p));
      const notes = paths.filter((p) => /\.md$/i.test(p));
      if (!onlyEdits) void get().refresh();
      else if (useSettingsStore.getState().settings.notesSort === "modified") laterRefresh();
      if (notes.length)
        void get()
          .refreshLinks(notes)
          .then((gone) => {
            if (gone && onlyEdits) void get().refresh();
          });
      const touched = new Set(paths);
      for (const note of get().notes) {
        if (touched.has(note.path) || note.missing) void get().checkDisk(note.path);
      }
    },

    createNote: async (dir = get().targetDir) => {
      const name = uniqueName(takenPaths(), dir, t().notes.untitled, ".md");
      const path = joinRelative(dir, name);
      try {
        await createEntry(abs(path), false);
        await get().refresh();
        await get().openNote(path);
        set({ renaming: path });
      } catch (error) {
        fail(error);
      }
    },

    createFolder: async (dir = get().targetDir) => {
      const name = uniqueName(takenPaths(), dir, t().notes.newFolderName);
      const path = joinRelative(dir, name);
      try {
        await createEntry(abs(path), true);
        await get().refresh();
        set((s) => ({
          expanded: { ...parentsOpen(path, s.expanded), [path]: true },
          targetDir: path,
          renaming: path,
        }));
      } catch (error) {
        fail(error);
      }
    },

    startRename: (renaming) => set({ renaming }),

    rename: async (path, raw) => {
      const entry = get().entries?.find((e) => e.path === path);
      if (!entry) return false;
      const clean = cleanName(raw);
      if (!clean) {
        showToast(t().notes.invalidName);
        return false;
      }
      const name = entry.isDir ? clean : noteFileName(clean);
      const to = joinRelative(parentOf(path), name);
      if (to === path) {
        set({ renaming: null });
        return true;
      }
      const sameIgnoringCase = to.toLowerCase() === path.toLowerCase();
      if (!sameIgnoringCase && takenPaths().some((p) => p.toLowerCase() === to.toLowerCase())) {
        showToast(t().notes.nameTaken(nameOf(to)));
        return false;
      }
      return relocate(path, to);
    },

    move: async (path, dir) => {
      // A sí misma, adentro de sí misma o al lugar donde ya está: nada que hacer.
      if (isInside(dir, path) || parentOf(path) === dir) return false;
      const to = joinRelative(dir, nameOf(path));
      if (takenPaths().some((p) => p.toLowerCase() === to.toLowerCase())) {
        showToast(t().notes.nameTaken(nameOf(to)));
        return false;
      }
      const moved = await relocate(path, to);
      if (moved) set((s) => ({ expanded: parentsOpen(to, s.expanded) }));
      return moved;
    },

    duplicate: async (path) => {
      try {
        const text = find(path)?.text ?? (await readFile(abs(path))).text ?? "";
        const dir = parentOf(path);
        const base = nameOf(path).replace(/\.md$/i, "");
        const copy = joinRelative(dir, uniqueName(takenPaths(), dir, base, ".md"));
        await createEntry(abs(copy), false);
        await writeFile(abs(copy), text, null);
        await get().refresh();
        void get().refreshLinks([copy]);
        await get().openNote(copy);
        set({ renaming: copy });
      } catch (error) {
        fail(error);
      }
    },

    trash: async (path) => {
      try {
        await trashEntry(abs(path));
      } catch (error) {
        fail(error);
        return;
      }
      // Lo que estaba abierto ahí adentro se cierra sin guardar: ya está en la papelera.
      for (const note of get().notes) if (isInside(note.path, path)) cancelAutosave(note.id);
      set((s) => {
        const notes = s.notes.filter((n) => !isInside(n.path, path));
        const stillOpen = s.active && notes.some((n) => n.path === s.active);
        return {
          notes,
          active: stillOpen ? s.active : (notes[0]?.path ?? null),
          targetDir: isInside(s.targetDir, path) ? parentOf(path) : s.targetDir,
          links: Object.fromEntries(Object.entries(s.links).filter(([k]) => !isInside(k, path))),
          categories: Object.fromEntries(
            Object.entries(s.categories).filter(([k]) => !isInside(k, path)),
          ),
          zones: Object.fromEntries(Object.entries(s.zones).filter(([k]) => !isInside(k, path))),
        };
      });
      updatePinned((p) => (isInside(p, path) ? null : p));
      remember();
      showToast(t().notes.trashed(nameOf(path)));
      await get().refresh();
    },

    togglePin: (path) => {
      const { settings, update } = useSettingsStore.getState();
      const pinned = settings.notesPinned.includes(path)
        ? settings.notesPinned.filter((p) => p !== path)
        : [...settings.notesPinned, path].slice(-MAX_PINNED_NOTES);
      update({ notesPinned: pinned });
    },

    openLink: async (target, source) => {
      const resolved = get().resolver.resolve({ target, markdown: false }, source);
      if (resolved) await get().openNote(resolved);
      else await get().openOrCreate(target);
    },

    openOrCreate: async (title) => {
      const existing = get().resolver.resolve({ target: title, markdown: false }, "");
      if (existing) {
        await get().openNote(existing);
        return;
      }
      // `[[Carpeta/Nota]]` crea la nota dentro de esa carpeta, si existe.
      const parts = title.split("/");
      const name = cleanName(parts.pop() ?? "");
      if (!name) {
        showToast(t().notes.invalidName);
        return;
      }
      const folder = parts.join("/");
      const dir = folder && takenPaths().includes(folder) ? folder : get().targetDir;
      const path = joinRelative(dir, noteFileName(name));
      try {
        await createEntry(abs(path), false);
        await get().refresh();
        await get().openNote(path);
        showToast(t().notes.created(name));
      } catch (error) {
        fail(error);
      }
    },

    setQuickOpen: (quickOpen) => set({ quickOpen }),

    setGraphOpen: (open) => {
      set(open ? { graphOpen: true, graphTab: true } : { graphOpen: false });
      if (open) rememberGraphTab(true);
    },
    closeGraph: () => {
      set({ graphOpen: false, graphTab: false });
      rememberGraphTab(false);
    },
  };
});

/** Nombre visible de la bóveda (el de su carpeta). */
export const vaultName = (vault: string) => baseName(vault);
