import { LoaderCircle } from "lucide-react";
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { alertAttention } from "@/agents/alerts";
import { sessionProvider } from "@/agents/session-provider";
import { Toast } from "@/components/ui/Toast";
import { Explorer } from "@/explorer/Explorer";
import { FileEditor } from "@/explorer/FileEditor";
import { GitPanel } from "@/git/GitPanel";
import { useT } from "@/i18n/i18n";
import { hasBackend, type LaunchSpec, type SessionInfo } from "@/lib/ipc";
import type { ShortcutAction } from "@/lib/shortcuts";
import { isShortcut } from "@/lib/use-shortcuts";
import { Mascot } from "@/mascot/Mascot";
import type { MascotAgent } from "@/mascot/mascot-mood";
import { switchProject } from "@/projects/project-actions";
import { projectOfSession, sessionsOfActiveProject } from "@/projects/project-sessions";
import { projectForPath } from "@/projects/projects";
import { useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { useMascotStore } from "@/stores/mascot-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { showToast } from "@/stores/toast-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { EmptyTerminal } from "./EmptyTerminal";
import { type DropZone, leaves, paneRects, type Rect, splitters, zoneAt } from "./pane-layout";
import { ResumeCard } from "./ResumeCard";
import { DropPreview, pct, Splitters } from "./SplitOverlay";
import { TerminalSearch } from "./TerminalSearch";
import { type StripTab, type TabBarHandlers, TabIcon, TerminalTabs } from "./TerminalTabs";
import { TerminalView } from "./TerminalView";
import { activeSession, visibleSessions } from "./tab-groups";
import { insertIndex, sessionTitle, tabLabel } from "./tab-identity";
import { tabStatus } from "./tab-status";
import { attachTerminalExtras } from "./terminal-extras";
import { attachSearch } from "./terminal-search";

/** Alto de la barra de pestañas de cada panel (px); la terminal va debajo. */
const STRIP_HEIGHT = 34;

type Drag = {
  /** Lo que se arrastra: una pestaña, o un grupo del navegador entero (su etiqueta). */
  sessionId: string | null;
  clusterId: string | null;
  title: string;
  provider: string | null;
  x: number;
  y: number;
  /** Panel bajo el puntero y zona (borde = dividir, centro = mover ahí). */
  target: string | null;
  zone: DropZone | null;
  /** Sobre la barra de pestañas de un panel: cuál y dónde quedaría. */
  reorder: { group: string; index: number } | null;
};

type TerminalAction = Extract<ShortcutAction, `terminal${string}`>;

const TERMINAL_ACTIONS: TerminalAction[] = [
  "terminalNew",
  "terminalClose",
  "terminalNext",
  "terminalPrevious",
  "terminalExplorer",
  "terminalFind",
];

/** Rectángulo de la terminal de un panel: el del panel menos su barra de pestañas. */
const bodyStyle = (r: Rect) => ({
  left: `${r.x * 100}%`,
  top: `calc(${r.y * 100}% + ${STRIP_HEIGHT}px)`,
  width: `${r.w * 100}%`,
  height: `calc(${r.h * 100}% - ${STRIP_HEIGHT}px)`,
});

/**
 * Vista Terminal: explorador a la izquierda y, al lado, las terminales. Cada panel de la vista
 * dividida es un grupo con sus propias pestañas (como los grupos de editores de VS Code).
 *
 * Todas las terminales quedan montadas en el mismo lugar del DOM (moverlas las reiniciaría): la
 * activa de cada panel se posiciona en el rectángulo de ese panel; las demás van con `hidden` y
 * sin WebGL.
 */
/** Hay un `<dialog>` abierto (p. ej. Ajustes) encima: la vista de atrás no reacciona a teclas. */
const modalOpen = () => document.querySelector("dialog[open]") !== null;

/** La mascota solo se redibuja si cambian sus agentes (ver `mascotAgents`). */
const MemoMascot = memo(Mascot);

/** Mismos valores en las mismas claves (para reusar objetos que no cambiaron). */
function shallowEqual<T extends object>(a: T, b: T): boolean {
  const ka = Object.keys(a) as (keyof T)[];
  return ka.length === Object.keys(b).length && ka.every((k) => Object.is(a[k], b[k]));
}

/** Terminal que se está abriendo: su pestaña provisional, en el panel `groupId`. */
type PendingTerminal = {
  id: string;
  /** Proyecto donde se pidió: en otro no se muestra. */
  project: string;
  groupId: string;
  label: string;
  provider: string | null;
};

/** Lo que hace el cuerpo de una sesión. Identidad estable: lo da la vista una sola vez. */
type PaneHandlers = {
  select: (sessionId: string) => void;
  resume: (session: SessionInfo) => void;
  exit: (session: SessionInfo, code: number | null) => void;
  attention: (sessionId: string) => void;
  userInput: (sessionId: string) => void;
  closeSearch: () => void;
};

type SessionPaneProps = {
  session: SessionInfo;
  /** Rectángulo de su panel, si es la activa de uno; si no, va oculta. */
  rect: Rect | undefined;
  /** Su panel tiene el foco. */
  focused: boolean;
  /** Tiene la barra de búsqueda abierta. */
  searching: boolean;
  findSignal: number;
  termFocus: number;
  h: PaneHandlers;
};

/**
 * El cuerpo de una sesión (su terminal). Memo: solo se vuelve a dibujar si cambia su sesión, su
 * lugar o su foco, no por lo que pase en las demás.
 */
const SessionPane = memo(function SessionPane({
  session: s,
  rect,
  focused,
  searching,
  findSignal,
  termFocus,
  h,
}: SessionPaneProps) {
  return (
    <div
      role="tabpanel"
      aria-hidden={!rect}
      // Las que no se ven van con `hidden` (display: none): xterm deja de dibujarlas,
      // aunque sigan recibiendo salida. `TerminalView` ignora el tamaño 0.
      className={`absolute ${rect ? "flex" : "hidden"}`}
      style={rect ? bodyStyle(rect) : undefined}
      onPointerDownCapture={() => {
        if (!focused) h.select(s.id);
      }}
    >
      {/* Con los mismos extras que el lienzo: ajustes de Terminal y Apariencia,
      portapapeles y avisos. Sin marco: la terminal ocupa todo el panel. */}
      <div className="lenz-term relative min-h-0 min-w-0 flex-1 bg-navy-950 pt-3 pr-2 pb-1 pl-4">
        {(s.dormant || (s.exited && s.conversation)) && (
          <ResumeCard
            dormant={!!s.dormant}
            claude={!!s.conversation}
            onResume={() => h.resume(s)}
          />
        )}
        {searching && rect && !s.dormant && (
          <TerminalSearch sessionId={s.id} focusSignal={findSignal} onClose={h.closeSearch} />
        )}
        {s.dormant ? (
          // Sin proceso: la última pantalla que guardó el daemon, quieta, detrás de la tarjeta.
          <TerminalView sessionId={s.id} frozen gpu={false} />
        ) : (
          <TerminalView
            sessionId={s.id}
            gpu={rect !== undefined}
            active={rect !== undefined && focused}
            focusSignal={termFocus}
            onExit={(code) => h.exit(s, code)}
            onUserInput={() => h.userInput(s.id)}
            onReady={(term) => {
              const stopExtras = attachTerminalExtras(term, {
                notify: showToast,
                onAttention: () => h.attention(s.id),
              });
              const stopSearch = attachSearch(s.id, term);
              return () => {
                stopSearch();
                stopExtras?.();
              };
            }}
          />
        )}
      </div>
    </div>
  );
});

export function TerminalScreen() {
  const messages = useT();
  const t = messages.terminal;
  const tx = messages.explorer;
  const sessions = useSessionsStore((s) => s.sessions);
  const createSession = useSessionsStore((s) => s.create);
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
  const programTitles = useSessionsStore((s) => s.programTitles);
  const groups = useWorkspaceStore((s) => s.groups);
  const layout = useWorkspaceStore((s) => s.layout);
  const focus = useWorkspaceStore((s) => s.focus);
  const providers = useWorkspaceStore((s) => s.providers);
  const profiles = useSettingsStore((s) => s.settings.profiles);
  const [drag, setDrag] = useState<Drag | null>(null);
  /**
   * Terminales que se están abriendo: su pestaña aparece al instante (la shell puede tardar en
   * arrancar). Solo viven aquí: no se guardan ni se ajustan a las sesiones del daemon.
   */
  const [pending, setPending] = useState<PendingTerminal[]>([]);
  const pendingSeq = useRef(0);
  const opening = pending.length > 0;
  const areaRef = useRef<HTMLDivElement>(null);
  /** Sesión con la barra de búsqueda abierta (una a la vez: la de la pestaña activa). */
  const [find, setFind] = useState<string | null>(null);
  const [findSignal, setFindSignal] = useState(0);
  /** Sube para devolverle el foco a la terminal activa (al cerrar la búsqueda). */
  const [termFocus, setTermFocus] = useState(0);
  // La búsqueda es de la pestaña activa del panel con el foco: si cambia, se cierra.
  const findTarget = groups[focus]?.active ?? null;
  useEffect(() => {
    if (find && find !== findTarget) setFind(null);
  }, [find, findTarget]);
  const workRef = useRef<HTMLDivElement>(null);
  const root = useExplorerRoot();
  const explorerOpen = useExplorerStore((s) => s.explorerOpen);
  const toggleExplorer = useExplorerStore((s) => s.toggleExplorer);
  const sidebarView = useExplorerStore((s) => s.sidebar);
  const hasFiles = useExplorerStore((s) => s.files.length > 0);
  const editorRatio = useExplorerStore((s) => s.editorRatio);
  const setEditorRatio = useExplorerStore((s) => s.setEditorRatio);
  const mascotOn = useSettingsStore((s) => s.settings.mascot);
  const attention = useMascotStore((s) => s.attention);
  const loadStatus = useSessionsStore((s) => s.status);
  const restoredAt = useWorkspaceStore((s) => s.restoredAt);
  const sessionsError = useSessionsStore((s) => s.error);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const projects = useSettingsStore((s) => s.settings.projects);
  const activeProject = useSettingsStore((s) => s.settings.activeProject);
  const assigned = useWorkspaceStore((s) => s.assigned);
  /** Proyecto que se está viendo (`""` si todavía no hay ninguno). */
  const projectKey = activeProject ?? "";
  const pendingHere = pending.filter((x) => x.project === projectKey);
  /** Proyectos en los que ya se intentó abrir una terminal porque no tenían ninguna. */
  const autoOpened = useRef(new Set<string>());
  /**
   * Shells que Lenz abrió y en las que el usuario todavía no escribió nada. Si se abrieron antes
   * de tener un proyecto y después se abre una carpeta, se cierran: el proyecto abre la suya ahí.
   */
  const untouched = useRef(new Set<string>());
  /** Sesiones que el usuario está cerrando: su fin no merece reacción de la mascota. */
  const closing = useRef(new Set<string>());

  /**
   * Proyecto de una sesión: el de la carpeta donde arrancó; si no está en ninguno (p. ej. un
   * agente con carpeta fija), el que se estaba viendo cuando apareció.
   */
  const keyOf = (s: SessionInfo) => projectOfSession(s, projects, assigned);
  const projectSessions = sessions.filter((s) => (keyOf(s) ?? projectKey) === projectKey);
  const projectIds = projectSessions.map((s) => s.id).join(" ");

  // Las pestañas del proyecto a la vista (al cambiar de proyecto, se cambian sus pestañas, y la
  // primera vez se trae del daemon cómo las dejó el usuario). Espera los ajustes: antes no se sabe
  // cuál es el proyecto.
  useEffect(() => {
    if (settingsLoaded) useWorkspaceStore.getState().switchProject(projectKey);
  }, [projectKey, settingsLoaded]);

  // Las sesiones fuera de todo proyecto quedan en el que se está viendo. Espera los ajustes
  // (ahí están los proyectos): antes, todas parecerían no tener proyecto.
  // Las que se abrieron sin ningún proyecto pasan al primero que se abra; la shell sin usar se
  // cierra, porque el proyecto abre la suya en su carpeta.
  useEffect(() => {
    if (!settingsLoaded) return;
    const free: string[] = [];
    for (const s of sessions) {
      if (projectForPath(projects, s.cwd)) continue;
      const owner = assigned[s.id];
      if (owner !== undefined && (owner !== "" || !projectKey)) continue;
      if (owner === "" && untouched.current.has(s.id)) {
        closing.current.add(s.id);
        untouched.current.delete(s.id);
        void useSessionsStore.getState().close(s.id);
      } else {
        free.push(s.id);
      }
    }
    if (free.length > 0) useWorkspaceStore.getState().assign(free, projectKey);
  }, [sessions, projects, assigned, projectKey, settingsLoaded]);

  // Las pestañas siguen a las sesiones vivas del daemon (las del proyecto a la vista). Hasta tener
  // la lista del daemon no se ajusta nada: si no, la vista guardada se quedaría sin pestañas.
  // También al llegar la vista guardada (`restoredAt`): se van las que ya no existen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `projectIds` resume la lista.
  useEffect(() => {
    if (loadStatus !== "ready") return;
    useWorkspaceStore.getState().syncTabs(projectIds ? projectIds.split(" ") : []);
  }, [projectIds, projectKey, loadStatus, restoredAt]);

  useEffect(() => {
    const ids = sessions.map((s) => s.id);
    useMascotStore.getState().prune(ids);
    useWorkspaceStore.getState().forget(ids);
  }, [sessions]);

  const byId = new Map(sessions.map((s) => [s.id, s]));
  const label = (s: SessionInfo) =>
    tabLabel(sessionTitle(s, programTitles[s.id]), sessions.indexOf(s), t.untitled);
  /** Agente de la sesión: el que se eligió al abrirla, o el perfil con ese nombre. */
  const providerOf = (s: SessionInfo) => sessionProvider(s, providers, profiles);

  const rects = useMemo(() => paneRects(layout), [layout]);
  const split = leaves(layout).length > 1;
  const activeId = groups[focus]?.active ?? null;
  /** Panel de cada sesión. */
  const groupBySession = new Map(
    Object.entries(groups).flatMap(([gid, g]) => g.tabs.map((id) => [id, gid] as const)),
  );

  // Mirar una pestaña (o volver a la ventana) quita su aviso.
  useEffect(() => {
    if (!activeId) return;
    const seen = () => {
      useMascotStore.getState().seen(activeId);
      useSessionsStore.getState().markSeen(activeId);
    };
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [activeId]);

  /** ¿El usuario está mirando esa terminal? (La activa del panel con el foco, con la ventana al frente.) */
  const looking = (sessionId: string) => {
    const state = useWorkspaceStore.getState();
    return (
      document.hasFocus() &&
      visibleSessions(state).includes(sessionId) &&
      activeSession(state) === sessionId
    );
  };

  const onAttention = (sessionId: string) => {
    alertAttention(sessionId);
    if (!looking(sessionId)) useMascotStore.getState().needsYou(sessionId);
  };

  const onExit = (session: SessionInfo, code: number | null) => {
    markExited(session.id, code);
    if (closing.current.delete(session.id)) return;
    useMascotStore.getState().react({
      kind: code === 0 ? "done" : "failed",
      sessionId: session.id,
      name: label(session),
      code,
    });
  };

  const nextAgents: MascotAgent[] = sessions.flatMap((s) => {
    const since = attention[s.id];
    return since === undefined
      ? []
      : [{ sessionId: s.id, name: label(s), state: "waiting", since }];
  });
  // La misma lista mientras no cambie: así la mascota no se redibuja con cada evento.
  const agentsRef = useRef<MascotAgent[]>([]);
  const prevAgents = agentsRef.current;
  if (
    nextAgents.length !== prevAgents.length ||
    nextAgents.some((a, i) => !shallowEqual(a, prevAgents[i] as MascotAgent))
  ) {
    agentsRef.current = nextAgents;
  }
  const mascotAgents = agentsRef.current;

  /**
   * Abre una terminal en el panel `groupId` (la shell, o el agente de `launch`), en la carpeta del
   * explorador. Con `zone`, en un panel nuevo a ese lado.
   */
  const open = async (groupId: string, launch?: LaunchSpec, provider?: string, zone?: DropZone) => {
    const store = useWorkspaceStore.getState();
    store.focusGroup(groupId);
    const project = projectKey;
    // La pestaña provisional, al final del panel: la real entra en el mismo lugar.
    const id = `pending-${++pendingSeq.current}`;
    const name = launch?.title?.trim() || t.untitled(sessions.length + pending.length + 1);
    setPending((list) => [
      ...list,
      { id, project, groupId, label: name, provider: provider ?? null },
    ]);
    const session = await createSession(launch, root);
    // En el mismo cuadro: sale la provisional y entra la real (sin parpadeo).
    setPending((list) => list.filter((x) => x.id !== id));
    if (!session) {
      showToast(t.openFailed);
      return;
    }
    if (provider) store.setProvider(session.id, provider);
    if (!launch) untouched.current.add(session.id);
    // Es del proyecto donde se abrió (aunque arranque en otra carpeta, como un agente con la suya).
    store.assign([session.id], project);
    // Si mientras tanto se cambió de proyecto, no se toca el que está a la vista: la pestaña
    // aparece al volver (al ajustarse a las sesiones vivas).
    if (useWorkspaceStore.getState().project !== project) return;
    // Sin esperar al efecto: así la pestaña ya está en el panel cuando se elige. Con la lista de
    // ahora, no la de antes de abrir: entretanto pudieron llegar otras (p. ej. las que no tenían
    // proyecto pasan al primero que se abre).
    store.syncTabs(sessionsOfActiveProject(useSessionsStore.getState().sessions).map((s) => s.id));
    if (zone) store.splitWithTab(session.id, groupId, zone);
    else store.selectTab(session.id);
  };

  const openRef = useRef(open);
  openRef.current = open;
  // Cada proyecto tiene al menos una terminal: si el que se está viendo no tiene, se abre una
  // en su carpeta. Un intento por proyecto (si la shell no arranca, no se reintenta en bucle).
  const projectCount = projectSessions.length;
  useEffect(() => {
    if (projectCount > 0) {
      autoOpened.current.delete(projectKey);
      return;
    }
    // Espera los ajustes: ahí están los proyectos y la shell elegida.
    if (!hasBackend() || loadStatus !== "ready" || !settingsLoaded) return;
    if (autoOpened.current.has(projectKey)) return;
    autoOpened.current.add(projectKey);
    void openRef.current(useWorkspaceStore.getState().focus);
  }, [projectCount, projectKey, loadStatus, settingsLoaded]);

  /** Ir a una sesión aunque sea de otro proyecto (p. ej. desde la mascota). */
  const goTo = (sessionId: string) => {
    const session = sessions.find((s) => s.id === sessionId);
    const key = session ? keyOf(session) : undefined;
    if (key !== undefined && key !== projectKey) switchProject(key || null);
    useWorkspaceStore.getState().selectTab(sessionId);
  };

  /** Arrastrar el separador entre el editor y las terminales. */
  const startEditorResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("lenz-resizing-x");
    const move = (ev: PointerEvent) => {
      const box = workRef.current?.getBoundingClientRect();
      if (box) setEditorRatio((ev.clientX - box.left) / box.width);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("lenz-resizing-x");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };

  // Cerrar la pestaña termina el proceso; `syncTabs` elige la vecina y quita el panel si queda vacío.
  const close = (sessionId: string) => {
    closing.current.add(sessionId);
    untouched.current.delete(sessionId);
    void closeSession(sessionId);
  };

  /**
   * Reanuda la conversación de Claude de una pestaña cerrada (o de antes de reiniciar el daemon):
   * `claude --resume` en la misma carpeta, en el mismo lugar de la barra, y quita la vieja.
   */
  const resume = async (old: SessionInfo) => {
    if (!old.conversation && !old.dormant) return;
    const store = useWorkspaceStore.getState();
    const gid = groupBySession.get(old.id) ?? store.focus;
    const index = store.groups[gid]?.tabs.indexOf(old.id) ?? -1;
    store.focusGroup(gid);
    closing.current.add(old.id);
    untouched.current.delete(old.id);
    // El store cambia la vieja por la nueva en un solo paso (y lo anota en `replacedBy`), así el
    // lienzo pasa el nodo a la nueva en vez de crear otro. También la renombra y cierra la vieja.
    const session = await useSessionsStore.getState().resume(old);
    if (!session) {
      closing.current.delete(old.id);
      showToast(t.resume.failed);
      return;
    }
    // La vieja ya salió de `sessions`: quitarla y sumar la nueva en el mismo paso deja la nueva en
    // el panel `gid` (no se vacía ni se cierra) y `index` vuelve a ser el lugar de la vieja.
    store.syncTabs([...projectSessions.map((s) => s.id).filter((id) => id !== old.id), session.id]);
    if (old.conversation) store.setProvider(session.id, "claude");
    if (index >= 0) store.moveTab(session.id, gid, index);
    store.selectTab(session.id);
  };

  const actions: Record<TerminalAction, () => void> = {
    terminalNew: () => void open(useWorkspaceStore.getState().focus),
    terminalClose: () => {
      const id = activeSession(useWorkspaceStore.getState());
      if (id) close(id);
    },
    terminalNext: () => useWorkspaceStore.getState().cycleTab(1),
    terminalPrevious: () => useWorkspaceStore.getState().cycleTab(-1),
    terminalExplorer: toggleExplorer,
    terminalFind: () => {
      const id = activeSession(useWorkspaceStore.getState());
      const session = sessions.find((x) => x.id === id);
      if (!id || !session || session.dormant) return;
      setFind(id);
      setFindSignal((n) => n + 1);
    },
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // Atajos de la vista. En fase de captura, para que la tecla no llegue a la terminal.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen()) return;
      const action = TERMINAL_ACTIONS.find((a) => isShortcut(e, a));
      if (!action) return;
      // Buscar es de la terminal: en el editor de archivos, `Mod+F` es la búsqueda del editor.
      const at = document.activeElement;
      if (
        action === "terminalFind" &&
        at &&
        at !== document.body &&
        !areaRef.current?.contains(at)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      actionsRef.current[action]();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Enter sobre una conversación de Claude que ya no corre la reanuda (la barra de `ResumeCard`).
  // El foco suele estar en la terminal (su textarea interno); otros campos de texto no cuentan.
  const resumeRef = useRef(resume);
  resumeRef.current = resume;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      if (modalOpen()) return;
      const target = e.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        (target?.matches("input, textarea, select") &&
          !target.classList.contains("xterm-helper-textarea"));
      if (typing) return;
      const id = activeSession(useWorkspaceStore.getState());
      const session = useSessionsStore.getState().sessions.find((s) => s.id === id);
      if (!session?.exited || !(session.conversation || session.dormant)) return;
      e.preventDefault();
      e.stopPropagation();
      void resumeRef.current(session);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // ---------------------------------------------------------------------------------------
  // Arrastrar una pestaña: a otra barra (mover/reordenar), al centro de un panel (mover ahí) o
  // a su borde (dividir).
  // ---------------------------------------------------------------------------------------

  const hitTest = (x: number, y: number): Pick<Drag, "target" | "zone" | "reorder"> => {
    for (const bar of document.querySelectorAll<HTMLElement>("[data-lenz-tablist]")) {
      const box = bar.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top - 4 && y <= box.bottom + 4) {
        const shown = [...bar.querySelectorAll<HTMLElement>("[data-tab-id]")];
        const edges = shown.map((el) => {
          const r = el.getBoundingClientRect();
          return [r.left, r.right] as [number, number];
        });
        const group = bar.dataset.lenzTablist ?? "";
        // Las pestañas de un grupo contraído no se dibujan: el índice es el de la barra completa.
        const at = insertIndex(x, edges);
        const index = shown[at]
          ? Number(shown[at].dataset.tabIndex)
          : Number(bar.dataset.tabCount ?? shown.length);
        return { target: null, zone: null, reorder: { group, index } };
      }
    }
    const box = areaRef.current?.getBoundingClientRect();
    if (!box) return { target: null, zone: null, reorder: null };
    const fx = (x - box.left) / box.width;
    const fy = (y - box.top) / box.height;
    for (const [id, r] of paneRects(useWorkspaceStore.getState().layout)) {
      if (fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h) {
        return { target: id, zone: zoneAt((fx - r.x) / r.w, (fy - r.y) / r.h), reorder: null };
      }
    }
    return { target: null, zone: null, reorder: null };
  };

  const startTabDrag = (e: ReactPointerEvent, sessionId: string) => {
    const session = byId.get(sessionId);
    startDrag(e, {
      sessionId,
      clusterId: null,
      title: session ? label(session) : "",
      provider: session ? providerOf(session) : null,
    });
  };

  const startClusterDrag = (e: ReactPointerEvent, clusterId: string) => {
    const cluster = useWorkspaceStore.getState().clusters[clusterId];
    if (!cluster) return;
    const title = cluster.name.trim() || t.groups.unnamed;
    startDrag(e, { sessionId: null, clusterId, title, provider: null });
  };

  const startDrag = (
    e: ReactPointerEvent,
    what: Pick<Drag, "sessionId" | "clusterId" | "title" | "provider">,
  ) => {
    if (e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!started) document.body.classList.add("lenz-dragging");
      started = true;
      setDrag({
        ...what,
        x: ev.clientX,
        y: ev.clientY,
        ...hitTest(ev.clientX, ev.clientY),
      });
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!started) return;
      document.body.classList.remove("lenz-dragging");
      setDrag(null);
      // El clic que sigue a soltar no cuenta (si no, la etiqueta del grupo se contraería).
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      if (ev.type !== "pointerup") return;
      const { target, zone, reorder } = hitTest(ev.clientX, ev.clientY);
      const store = useWorkspaceStore.getState();
      const { sessionId, clusterId } = what;
      if (clusterId) {
        if (reorder) store.moveCluster(clusterId, reorder.group, reorder.index);
        else if (target && zone) store.splitWithCluster(clusterId, target, zone);
      } else if (sessionId) {
        if (reorder) store.moveTab(sessionId, reorder.group, reorder.index);
        else if (target && zone) store.splitWithTab(sessionId, target, zone);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  // Los botones del explorador y de git van en el panel de arriba a la izquierda.
  const cornerGroup = [...rects].find(([, r]) => r.x === 0 && r.y === 0)?.[0] ?? null;

  // Se reusan los objetos que no cambiaron: `TerminalTabs` y `Tab` (memo) solo se redibujan si
  // cambia lo suyo (un título nuevo de otra pestaña no los toca).
  const tabCache = useRef(new Map<string, StripTab>());
  const barCache = useRef(new Map<string, StripTab[]>());
  const stripTab = (s: SessionInfo): StripTab => {
    const next: StripTab = {
      sessionId: s.id,
      label: label(s),
      title: s.title,
      cwd: s.cwd,
      exited: s.exited,
      exitCode: s.exitCode,
      provider: providerOf(s),
      status: tabStatus(s),
    };
    const prev = tabCache.current.get(s.id);
    if (prev && shallowEqual(prev, next)) return prev;
    tabCache.current.set(s.id, next);
    return next;
  };
  const tabsOf = (groupId: string): StripTab[] => {
    const next = (groups[groupId]?.tabs ?? []).flatMap((id) => {
      const s = byId.get(id);
      return s ? [stripTab(s)] : [];
    });
    const prev = barCache.current.get(groupId);
    if (prev && prev.length === next.length && prev.every((x, i) => x === next[i])) return prev;
    barCache.current.set(groupId, next);
    return next;
  };

  /** La provisional más nueva del panel (es la que se ve mientras se abre). */
  const pendingIn = (groupId: string) => pendingHere.filter((x) => x.groupId === groupId).at(-1);
  const withPending = (groupId: string, tabs: StripTab[]): StripTab[] => {
    const mine = pendingHere.filter((x) => x.groupId === groupId);
    if (mine.length === 0) return tabs;
    return [
      ...tabs,
      ...mine.map((x) => ({
        sessionId: x.id,
        label: x.label,
        title: x.label,
        cwd: root ?? "",
        exited: false,
        exitCode: null,
        provider: x.provider,
        status: null,
        pending: true,
      })),
    ];
  };

  // Lo que se pasa a los hijos memo: siempre las mismas funciones, que llaman a la versión de
  // este render (así no se redibujan solo porque las funciones de aquí son nuevas).
  const latest = useRef({
    open,
    close,
    resume,
    onExit,
    onAttention,
    startTabDrag,
    startClusterDrag,
  });
  latest.current = { open, close, resume, onExit, onAttention, startTabDrag, startClusterDrag };
  const barHandlers = useMemo<TabBarHandlers>(
    () => ({
      select: (id) => useWorkspaceStore.getState().selectTab(id),
      close: (id) => latest.current.close(id),
      rename: (id, title) => void useSessionsStore.getState().rename(id, title),
      newTerminal: (gid, launch, provider) => void latest.current.open(gid, launch, provider),
      split: (gid, zone) => void latest.current.open(gid, undefined, undefined, zone),
      merge: (gid) => useWorkspaceStore.getState().mergeGroup(gid),
      showSidebar: (view) => useExplorerStore.getState().showSidebar(view),
      tabPointerDown: (e, id) => latest.current.startTabDrag(e, id),
      clusterPointerDown: (e, id) => latest.current.startClusterDrag(e, id),
    }),
    [],
  );
  const paneHandlers = useMemo<PaneHandlers>(
    () => ({
      select: (id) => useWorkspaceStore.getState().selectTab(id),
      resume: (session) => void latest.current.resume(session),
      exit: (session, code) => latest.current.onExit(session, code),
      attention: (id) => latest.current.onAttention(id),
      userInput: (id) => untouched.current.delete(id),
      closeSearch: () => {
        setFind(null);
        setTermFocus((n) => n + 1);
      },
    }),
    [],
  );
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const mascotGoTo = useCallback((id: string) => goToRef.current(id), []);
  const mascotNew = useCallback(
    () => void latest.current.open(useWorkspaceStore.getState().focus),
    [],
  );

  return (
    <div className="flex h-full min-h-0 bg-navy-950">
      {explorerOpen && (
        <div className="w-[264px] flex-none">
          {sidebarView === "git" ? <GitPanel /> : <Explorer />}
        </div>
      )}
      <div ref={workRef} className="relative flex min-w-0 flex-1">
        {hasFiles && (
          <>
            <div className="relative min-w-0 flex-none" style={{ width: `${editorRatio * 100}%` }}>
              <FileEditor />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: separador arrastrable, no una regla visual. */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={tx.resize}
              aria-valuenow={Math.round(editorRatio * 100)}
              tabIndex={-1}
              onPointerDown={startEditorResize}
              className="group relative z-20 -mx-[4px] flex w-[9px] flex-none cursor-col-resize justify-center"
            >
              <span className="h-full w-px bg-navy-800 transition-colors group-hover:bg-electric-400 motion-reduce:transition-none" />
            </div>
          </>
        )}
        <div ref={areaRef} className="relative min-h-0 min-w-0 flex-1">
          {projectSessions.length === 0 && pendingHere.length === 0 ? (
            // Mientras se abre la primera terminal del proyecto no se muestra nada (evita un parpadeo).
            (!hasBackend() || (!opening && autoOpened.current.has(projectKey))) && (
              <EmptyTerminal
                project={projects.find((p) => p.id === activeProject)?.name ?? null}
                failed={loadStatus === "ready" && sessionsError !== null}
                onOpen={(launch, provider) => void open(focus, launch, provider)}
              />
            )
          ) : (
            <>
              {[...rects].map(([groupId, rect]) => {
                const group = groups[groupId];
                return (
                  <div
                    key={groupId}
                    className="absolute z-10"
                    style={{ ...pct(rect), height: STRIP_HEIGHT }}
                  >
                    <TerminalTabs
                      groupId={groupId}
                      tabs={withPending(groupId, tabsOf(groupId))}
                      activeId={pendingIn(groupId)?.id ?? group?.active ?? null}
                      focused={!split || groupId === focus}
                      handlers={barHandlers}
                      canMerge={split}
                      sidebarView={
                        groupId === cornerGroup ? (explorerOpen ? sidebarView : null) : undefined
                      }
                      draggingId={drag?.sessionId ?? null}
                      draggingClusterId={drag?.clusterId ?? null}
                      dropIndex={drag?.reorder?.group === groupId ? drag.reorder.index : null}
                    />
                  </div>
                );
              })}

              {sessions.map((s) => {
                const gid = groupBySession.get(s.id);
                const rect = gid && groups[gid]?.active === s.id ? rects.get(gid) : undefined;
                const searching = find === s.id;
                return (
                  <SessionPane
                    key={s.id}
                    session={s}
                    rect={rect}
                    // Solo importa en la que se ve (las ocultas no reciben clics ni foco).
                    focused={rect !== undefined && gid === focus}
                    searching={searching}
                    findSignal={searching ? findSignal : 0}
                    termFocus={termFocus}
                    h={paneHandlers}
                  />
                );
              })}

              {[...rects].map(([groupId, rect]) =>
                pendingIn(groupId) ? (
                  <div
                    key={`pending-${groupId}`}
                    aria-hidden
                    className="absolute z-[5] grid place-items-center bg-navy-950"
                    style={bodyStyle(rect)}
                  >
                    <span className="flex items-center gap-2 text-ice/60 text-small">
                      <LoaderCircle
                        strokeWidth={2.25}
                        className="size-4 animate-spin motion-reduce:animate-none"
                      />
                      {t.opening}
                    </span>
                  </div>
                ) : null,
              )}

              {split && (
                <Splitters
                  splitters={splitters(layout)}
                  area={() => areaRef.current?.getBoundingClientRect()}
                  onResize={(path, ratio) => useWorkspaceStore.getState().setRatio(path, ratio)}
                />
              )}

              {drag && (
                <DropPreview
                  target={drag.target ? (rects.get(drag.target) ?? null) : null}
                  zone={drag.zone}
                  reorder={drag.reorder !== null}
                  icon={<TabIcon provider={drag.provider} dim={false} />}
                  title={drag.title}
                  x={drag.x}
                  y={drag.y}
                />
              )}

              {mascotOn && (
                <MemoMascot agents={mascotAgents} onGoTo={mascotGoTo} onNewTerminal={mascotNew} />
              )}
            </>
          )}

          <Toast />
        </div>
      </div>
    </div>
  );
}
