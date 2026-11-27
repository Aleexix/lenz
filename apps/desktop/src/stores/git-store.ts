import { create } from "zustand";
import { baseName } from "@/explorer/paths";
import { t } from "@/i18n/i18n";
import {
  type GitPanel,
  gitCommit,
  gitPanel,
  gitPush,
  gitStage,
  suggestCommitMessage,
} from "@/lib/ipc";
import { useActivityStore } from "./activity-store";
import { useExplorerStore } from "./explorer-store";
import { showToast } from "./toast-store";

/** Nombre del repositorio para la actividad reciente: su carpeta. */
const repoName = (root: string) => baseName(root) || root;

/** Lo que está haciendo el panel (para deshabilitar botones y mostrar el spinner). */
export type GitBusy = "stage" | "commit" | "push" | "suggest";

type GitState = {
  /** Carpeta que se pidió (la del proyecto) y lo que respondió git; `null` si no es un repo. */
  path: string | null;
  panel: GitPanel | null;
  loaded: boolean;
  /** Mensaje escrito en cada repositorio (por raíz), para no perderlo al cambiar de vista. */
  messages: Record<string, string>;
  busy: GitBusy | null;
  error: string | null;
  refresh: (path: string) => Promise<void>;
  setMessage: (text: string) => void;
  stage: (paths: string[], stage: boolean) => Promise<void>;
  commit: (push: boolean) => Promise<void>;
  push: () => Promise<void>;
  suggest: () => Promise<void>;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Panel de git de la vista Terminal. Copia de lo que dice git (el daemon lo corre por CLI). */
export const useGitStore = create<GitState>((set, get) => {
  /** Corre una acción del panel: marca qué hace, guarda el error y vuelve a leer el estado. */
  const act = async (busy: GitBusy, run: (root: string) => Promise<void>) => {
    const root = get().panel?.root;
    if (!root || get().busy) return;
    set({ busy, error: null });
    try {
      await run(root);
    } catch (error) {
      set({ error: message(error) });
    } finally {
      set({ busy: null });
      const path = get().path;
      if (path) await get().refresh(path);
      // Las letras M, U, A del explorador también cambian.
      void useExplorerStore.getState().refreshGit();
    }
  };

  return {
    path: null,
    panel: null,
    loaded: false,
    messages: {},
    busy: null,
    error: null,

    refresh: async (path) => {
      if (get().path !== path) set({ path, panel: null, loaded: false, error: null });
      try {
        const panel = await gitPanel(path);
        if (get().path === path) set({ panel, loaded: true });
      } catch (error) {
        if (get().path === path) set({ loaded: true, error: message(error) });
      }
    },

    setMessage: (text) => {
      const root = get().panel?.root;
      if (root) set((s) => ({ messages: { ...s.messages, [root]: text } }));
    },

    stage: (paths, stage) => act("stage", (root) => gitStage(root, paths, stage)),

    commit: (push) =>
      act(push ? "push" : "commit", async (root) => {
        await gitCommit(root, get().messages[root] ?? "", push);
        useActivityStore.getState().log(push ? "push" : "commit", repoName(root));
        set((s) => ({ messages: { ...s.messages, [root]: "" } }));
        showToast(push ? t().git.pushed : t().git.committed);
      }),

    push: () =>
      act("push", async (root) => {
        await gitPush(root);
        useActivityStore.getState().log("push", repoName(root));
        showToast(t().git.pushedOnly);
      }),

    suggest: () =>
      act("suggest", async (root) => {
        const text = await suggestCommitMessage(root);
        set((s) => ({ messages: { ...s.messages, [root]: text } }));
      }),
  };
});
