import { create } from "zustand";
import { normalizeText as normalize, typedTexts } from "@/chat/chat-model";
import {
  type ChatChunk,
  type ChatConversation,
  type ChatEntry,
  hasBackend,
  listChats,
  readChat,
} from "@/lib/ipc";

/** Mensajes que se piden al abrir una conversación (los últimos). */
const FIRST_ENTRIES = 400;
/** Mensajes como mucho en memoria: los más viejos se sueltan. */
const MAX_ENTRIES = 3000;
/** Un mensaje enviado que Claude no guardó en este tiempo deja de mostrarse como enviado. */
const OUTBOX_MS = 90_000;

/** Chat nuevo ya lanzado. `sent`: Claude arrancó y ya se le pasó el primer mensaje. */
type PendingChat = { sessionId: string; text: string; sent?: boolean };

/** Datos de la conversación abierta para el encabezado (lo último que se leyó). */
export type ChatMeta = {
  model: string | null;
  gitBranch: string | null;
  contextTokens: number | null;
};

const NO_META: ChatMeta = { model: null, gitBranch: null, contextTokens: null };

/** Junta lo nuevo con lo que se sabía: lo que no vino en el trozo se mantiene. */
const mergeMeta = (meta: ChatMeta, chunk: ChatChunk): ChatMeta => ({
  model: chunk.model ?? meta.model,
  gitBranch: chunk.gitBranch ?? meta.gitBranch,
  contextTokens: chunk.contextTokens ?? meta.contextTokens,
});

type ChatState = {
  /** Carpeta de la que es la lista (`null`: todavía no se pidió). */
  cwd: string | null;
  conversations: ChatConversation[];
  listLoading: boolean;
  selected: string | null;
  entries: ChatEntry[];
  /** Hasta dónde se leyó el archivo de la conversación (bytes). */
  offset: number;
  /** Quedaron mensajes más viejos sin mostrar. */
  truncated: boolean;
  loading: boolean;
  error: string | null;
  meta: ChatMeta;
  /** Se está escribiendo un chat nuevo (a la derecha va la caja para el primer mensaje). */
  newChat: boolean;
  /**
   * Chat nuevo ya lanzado: su terminal y el primer mensaje. Se mantiene hasta que Claude crea la
   * conversación (la informan sus hooks) y pasa a ser la seleccionada.
   */
  pending: PendingChat | null;
  startNewChat: () => void;
  setPending: (pending: PendingChat | null) => void;
  /**
   * Mensajes enviados desde el chat que Claude todavía no guardó en la conversación: se muestran
   * al instante y se quitan cuando llega el de verdad.
   */
  outbox: { text: string; at: number }[];
  sent: (text: string) => void;
  /** Cuándo se envió el último mensaje desde el chat (ms; 0 si nunca). */
  lastSent: number;
  /** Mensajes escritos mientras Claude trabajaba: salen de a uno cuando termina. */
  queue: { id: number; text: string }[];
  enqueue: (text: string) => void;
  /** Saca el primero de la cola (para enviarlo) o el de `id` (si el usuario lo quita). */
  dequeue: (id?: number) => string | null;
  /** Texto para poner en la caja (Editar un mensaje); `at` lo distingue si se repite. */
  draftSeed: { text: string; at: number } | null;
  editDraft: (text: string) => void;
  /** Grupo de la lista al que se le está poniendo nombre. */
  editingGroup: string | null;
  setEditingGroup: (id: string | null) => void;
  /** Mensajes que llegaron mientras se miraba (no al abrir): se muestran escribiéndose. */
  fresh: Record<string, true>;
  /** Relee la lista de conversaciones del proyecto. */
  loadList: (cwd: string | null) => Promise<void>;
  /**
   * Abre una conversación. `carry`: un mensaje recién enviado que todavía puede no estar
   * guardado (el primero de un chat nuevo): se sigue viendo como enviado mientras carga.
   */
  select: (id: string | null, carry?: string) => Promise<void>;
  /** Lee lo nuevo de la conversación abierta (se llama cada poco mientras se ve). */
  poll: () => Promise<void>;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Vista Chat: la lista de conversaciones de Claude Code del proyecto y los mensajes de la
 * abierta. Es una copia de lo que hay en los archivos de Claude Code (los lee el daemon).
 */
export const useChatStore = create<ChatState>((set, get) => ({
  cwd: null,
  conversations: [],
  listLoading: false,
  selected: null,
  entries: [],
  offset: 0,
  truncated: false,
  loading: false,
  error: null,
  meta: NO_META,
  newChat: false,
  pending: null,
  outbox: [],
  fresh: {},

  lastSent: 0,
  queue: [],
  draftSeed: null,
  editingGroup: null,
  setEditingGroup: (editingGroup) => set({ editingGroup }),
  enqueue: (text) =>
    set((s) => ({ queue: [...s.queue, { id: Date.now() + Math.random(), text }] })),
  dequeue: (id) => {
    const { queue } = get();
    const item = id === undefined ? queue[0] : queue.find((q) => q.id === id);
    if (!item) return null;
    set({ queue: queue.filter((q) => q !== item) });
    return item.text;
  },
  editDraft: (text) => set({ draftSeed: { text, at: Date.now() } }),
  sent: (text) =>
    set((s) => ({ outbox: [...s.outbox, { text, at: Date.now() }], lastSent: Date.now() })),

  startNewChat: () =>
    set({
      newChat: true,
      selected: null,
      entries: [],
      offset: 0,
      truncated: false,
      error: null,
      meta: NO_META,
    }),

  setPending: (pending) => set({ pending }),

  loadList: async (cwd) => {
    if (cwd !== get().cwd) {
      set({
        cwd,
        conversations: [],
        selected: null,
        entries: [],
        offset: 0,
        truncated: false,
        newChat: false,
        pending: null,
      });
    }
    if (!cwd || !hasBackend()) return;
    set({ listLoading: true });
    try {
      const conversations = await listChats(cwd);
      if (get().cwd === cwd) set({ conversations, error: null });
    } catch (error) {
      if (get().cwd === cwd) set({ error: message(error) });
    } finally {
      if (get().cwd === cwd) set({ listLoading: false });
    }
  },

  select: async (id, carry) => {
    set({
      selected: id,
      newChat: false,
      entries: [],
      offset: 0,
      truncated: false,
      error: null,
      meta: NO_META,
      outbox: carry ? [{ text: carry, at: Date.now() }] : [],
      queue: [],
      draftSeed: null,
      fresh: {},
    });
    if (!id || !hasBackend()) return;
    set({ loading: true });
    try {
      const chunk = await readChat(id, 0, FIRST_ENTRIES);
      if (get().selected !== id) return;
      // Si el mensaje que se traía ya está guardado, deja de mostrarse aparte.
      const typed = typedTexts(chunk.entries);
      const outbox = get().outbox.filter((m) => !typed.includes(normalize(m.text)));
      set({
        entries: chunk.entries,
        offset: chunk.offset,
        truncated: chunk.truncated,
        meta: mergeMeta(NO_META, chunk),
        outbox,
      });
    } catch (error) {
      if (get().selected === id) set({ error: message(error) });
    } finally {
      if (get().selected === id) set({ loading: false });
    }
  },

  poll: async () => {
    const { selected: id, offset, loading } = get();
    if (!id || loading || !hasBackend()) return;
    try {
      const chunk = await readChat(id, offset, MAX_ENTRIES);
      if (get().selected !== id || get().offset !== offset) return;
      // Lo enviado que ya guardó Claude (o que lleva demasiado esperando) se quita.
      const arrived = typedTexts(chunk.entries);
      const now = Date.now();
      const outbox = get().outbox.filter((m) => {
        const i = arrived.indexOf(normalize(m.text));
        if (i >= 0) arrived.splice(i, 1);
        return i < 0 && now - m.at < OUTBOX_MS;
      });
      if (outbox.length !== get().outbox.length) set({ outbox });
      if (chunk.entries.length === 0 && chunk.offset === offset) return;
      const entries = [...get().entries, ...chunk.entries];
      const fresh = { ...get().fresh };
      for (const entry of chunk.entries) if (entry.uuid) fresh[entry.uuid] = true;
      const extra = entries.length - MAX_ENTRIES;
      set({
        entries: extra > 0 ? entries.slice(extra) : entries,
        fresh,
        offset: chunk.offset,
        truncated: get().truncated || extra > 0,
        meta: mergeMeta(get().meta, chunk),
      });
    } catch {
      // Se vuelve a intentar en el próximo ciclo.
    }
  },
}));
