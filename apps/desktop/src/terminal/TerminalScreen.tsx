import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { alertAttention } from "@/agents/alerts";
import { EmptyState } from "@/app/EmptyState";
import { CanvasToast } from "@/canvas/CanvasToast";
import { attachTerminalExtras } from "@/canvas/terminal-extras";
import { Button } from "@/components/ui/Button";
import { Explorer } from "@/explorer/Explorer";
import { FileEditor } from "@/explorer/FileEditor";
import { useT } from "@/i18n/i18n";
import { hasBackend, type SessionInfo, writeInput } from "@/lib/ipc";
import type { ShortcutAction } from "@/lib/shortcuts";
import { isShortcut, useShortcutLabel } from "@/lib/use-shortcuts";
import { Mascot } from "@/mascot/Mascot";
import type { MascotAgent } from "@/mascot/mascot-mood";
import { useCanvasStore } from "@/stores/canvas-store";
import { useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { useMascotStore } from "@/stores/mascot-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  type DropZone,
  dropOnPane,
  leaf,
  leaves,
  type PaneNode,
  paneRects,
  removePane,
  replaceSession,
  setRatio,
  splitters,
  zoneAt,
} from "./pane-layout";
import { DropPreview, pct, Splitters } from "./SplitOverlay";
import { TerminalTabs } from "./TerminalTabs";
import { TerminalView } from "./TerminalView";
import { insertIndex, tabColor, tabLabel } from "./tab-identity";

type Drag = {
  sessionId: string;
  title: string;
  /** Posición (1, 2, …) de la pestaña arrastrada, para reconocerla. */
  number: number;
  x: number;
  y: number;
  target: string | null;
  zone: DropZone | null;
  /** Sobre la barra de pestañas: dónde quedaría al soltarla (reordenar). */
  reorderIndex: number | null;
};

type TerminalAction = Extract<ShortcutAction, `terminal${string}`>;

const TERMINAL_ACTIONS: TerminalAction[] = [
  "terminalNew",
  "terminalClose",
  "terminalNext",
  "terminalPrevious",
  "terminalSearch",
  "terminalExplorer",
];

/**
 * Vista Terminal: una pestaña por sesión del daemon, y una vista dividida de 2 a 4 paneles que se
 * arma arrastrando pestañas sobre el área de terminales.
 *
 * Todas las terminales quedan montadas en el mismo lugar del DOM (moverlas las reiniciaría): cada
 * una se posiciona en el rectángulo de su panel, y las que no se ven van con `hidden` y sin WebGL.
 */
export function TerminalScreen() {
  const messages = useT();
  const t = messages.terminal;
  const tx = messages.explorer;
  const sessions = useSessionsStore((s) => s.sessions);
  const createSession = useSessionsStore((s) => s.create);
  const closeSession = useSessionsStore((s) => s.close);
  const renameSession = useSessionsStore((s) => s.rename);
  const markExited = useSessionsStore((s) => s.markExited);
  const showToast = useCanvasStore((s) => s.showToast);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeId = useWorkspaceStore((s) => s.activeSessionId);
  const layout = useWorkspaceStore((s) => s.layout);
  const syncTabs = useWorkspaceStore((s) => s.syncTabs);
  const setActiveSession = useWorkspaceStore((s) => s.setActiveSession);
  const setLayout = useWorkspaceStore((s) => s.setLayout);
  const moveTab = useWorkspaceStore((s) => s.moveTab);
  const [searchId, setSearchId] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const root = useExplorerRoot();
  const explorerOpen = useExplorerStore((s) => s.explorerOpen);
  const toggleExplorer = useExplorerStore((s) => s.toggleExplorer);
  const hasFiles = useExplorerStore((s) => s.files.length > 0);
  const editorRatio = useExplorerStore((s) => s.editorRatio);
  const setEditorRatio = useExplorerStore((s) => s.setEditorRatio);
  const mascotOn = useSettingsStore((s) => s.settings.mascot);
  const attention = useMascotStore((s) => s.attention);
  /** Sesiones que el usuario está cerrando: su fin no merece reacción de la mascota. */
  const closing = useRef(new Set<string>());
  const keys = {
    new: useShortcutLabel("terminalNew"),
    close: useShortcutLabel("terminalClose"),
    next: useShortcutLabel("terminalNext"),
    search: useShortcutLabel("terminalSearch"),
  };

  // Las pestañas siguen a las sesiones vivas del daemon.
  useEffect(() => {
    const ids = sessions.map((s) => s.id);
    syncTabs(ids);
    useMascotStore.getState().prune(ids);
  }, [sessions, syncTabs]);

  const byId = new Map(sessions.map((s) => [s.id, s]));
  const ordered = tabs.flatMap((id) => {
    const session = byId.get(id);
    return session ? [session] : [];
  });
  const label = (s: SessionInfo) => tabLabel(s.title, ordered.indexOf(s), t.untitled);

  const splitView = layout?.kind === "split" ? layout : null;
  const tree: PaneNode | null = splitView ?? (activeId ? leaf(activeId) : null);
  const rects = tree ? paneRects(tree) : new Map();
  const treeRef = useRef(tree);
  treeRef.current = tree;

  // Mirar una pestaña (o volver a la ventana) quita su aviso.
  useEffect(() => {
    if (!activeId) return;
    const seen = () => useMascotStore.getState().seen(activeId);
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [activeId]);

  /** ¿El usuario está mirando esa terminal? (En un panel visible, con la ventana al frente.) */
  const looking = (sessionId: string) =>
    document.hasFocus() &&
    treeRef.current !== null &&
    paneRects(treeRef.current).has(sessionId) &&
    useWorkspaceStore.getState().activeSessionId === sessionId;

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

  const mascotAgents: MascotAgent[] = ordered.flatMap((s) => {
    const since = attention[s.id];
    return since === undefined
      ? []
      : [{ sessionId: s.id, name: label(s), state: "waiting", since }];
  });

  // En la vista dividida, el foco siempre está en uno de sus paneles.
  useEffect(() => {
    if (splitView && activeId && !leaves(splitView).includes(activeId)) {
      setActiveSession(leaves(splitView)[0] ?? null);
    }
  }, [splitView, activeId, setActiveSession]);

  /** Elegir una pestaña: en la vista dividida, la muestra en el panel con el foco. */
  const select = (sessionId: string) => {
    if (splitView && activeId && !leaves(splitView).includes(sessionId)) {
      setLayout(replaceSession(splitView, activeId, sessionId));
    }
    setActiveSession(sessionId);
  };

  // Las terminales nuevas arrancan en la carpeta abierta en el explorador.
  const open = async () => {
    const session = await createSession(undefined, root);
    if (session) select(session.id);
  };

  /** Escribe `@ruta` en la terminal activa (sin enviarlo) para preguntarle al agente por el archivo. */
  const mention = (relative: string) => {
    if (!activeId) return;
    const quoted = /\s/.test(relative) ? `"${relative}"` : relative;
    void writeInput(activeId, `@${quoted} `).catch(() => {});
    setFocusSignal((n) => n + 1);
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

  // Cerrar la pestaña termina el proceso; `syncTabs` elige la vecina y la quita de los paneles.
  const close = (sessionId: string) => {
    if (searchId === sessionId) setSearchId(null);
    closing.current.add(sessionId);
    void closeSession(sessionId);
  };

  /** Pestaña vecina en la dirección indicada, dando la vuelta en los extremos. */
  const cycle = (step: 1 | -1) => {
    // En la vista dividida recorre los paneles; si no, las pestañas.
    const ids = splitView ? leaves(splitView) : ordered.map((s) => s.id);
    if (ids.length < 2) return;
    const index = activeId ? ids.indexOf(activeId) : -1;
    const next = ids[(index + step + ids.length) % ids.length];
    if (next) setActiveSession(next);
  };

  const actions: Record<TerminalAction, () => void> = {
    terminalNew: () => void open(),
    terminalClose: () => activeId && close(activeId),
    terminalNext: () => cycle(1),
    terminalPrevious: () => cycle(-1),
    terminalSearch: () => activeId && setSearchId(activeId),
    terminalExplorer: toggleExplorer,
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // Atajos de la vista. En fase de captura, para que la tecla no llegue a la terminal.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = TERMINAL_ACTIONS.find((a) => isShortcut(e, a));
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      actionsRef.current[action]();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // ---------------------------------------------------------------------------------------
  // Arrastrar una pestaña para dividir la vista o reordenar.
  // ---------------------------------------------------------------------------------------

  /** Qué panel y qué zona hay bajo el puntero, o dónde caería en la barra de pestañas. */
  const hitTest = (x: number, y: number): Pick<Drag, "target" | "zone" | "reorderIndex"> => {
    const bar = document.querySelector<HTMLElement>("[data-lenz-tablist]");
    const barBox = bar?.getBoundingClientRect();
    if (bar && barBox && y >= barBox.top - 6 && y <= barBox.bottom + 6) {
      const edges = [...bar.querySelectorAll<HTMLElement>("[data-tab-id]")].map((el) => {
        const r = el.getBoundingClientRect();
        return [r.left, r.right] as [number, number];
      });
      return { target: null, zone: null, reorderIndex: insertIndex(x, edges) };
    }
    const box = areaRef.current?.getBoundingClientRect();
    const current = treeRef.current;
    if (!box || !current) return { target: null, zone: null, reorderIndex: null };
    const fx = (x - box.left) / box.width;
    const fy = (y - box.top) / box.height;
    for (const [id, r] of paneRects(current)) {
      if (fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h) {
        return { target: id, zone: zoneAt((fx - r.x) / r.w, (fy - r.y) / r.h), reorderIndex: null };
      }
    }
    return { target: null, zone: null, reorderIndex: null };
  };

  const startTabDrag = (e: ReactPointerEvent, sessionId: string) => {
    if (e.button !== 0) return;
    const index = ordered.findIndex((s) => s.id === sessionId);
    const session = ordered[index];
    const title = session ? label(session) : "";
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!started) document.body.classList.add("lenz-dragging");
      started = true;
      setDrag({
        sessionId,
        title,
        number: index + 1,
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
      if (ev.type !== "pointerup") return;
      const { target, zone, reorderIndex } = hitTest(ev.clientX, ev.clientY);
      if (reorderIndex !== null) {
        moveTab(sessionId, reorderIndex);
        return;
      }
      const current = treeRef.current;
      if (!target || !zone || !current) return;
      setLayout(dropOnPane(current, target, sessionId, zone));
      setActiveSession(sessionId);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-navy-950">
      <TerminalTabs
        tabs={ordered.map((s, i) => ({
          sessionId: s.id,
          title: s.title,
          cwd: s.cwd,
          number: i + 1,
          exited: s.exited,
          exitCode: s.exitCode,
          inView: rects.has(s.id),
        }))}
        activeId={activeId}
        onSelect={select}
        onClose={close}
        onRename={(sessionId, title) => void renameSession(sessionId, title)}
        onNew={() => void open()}
        onSearch={actions.terminalSearch}
        onTabPointerDown={startTabDrag}
        draggingId={drag?.sessionId ?? null}
        dropIndex={drag?.reorderIndex ?? null}
        explorerOpen={explorerOpen}
        onToggleExplorer={toggleExplorer}
      />

      <div className="flex min-h-0 flex-1">
        {explorerOpen && (
          <div className="w-60 flex-none">
            <Explorer />
          </div>
        )}
        <div ref={workRef} className="relative flex min-w-0 flex-1">
          {hasFiles && (
            <>
              <div
                className="relative min-w-0 flex-none"
                style={{ width: `${editorRatio * 100}%` }}
              >
                <FileEditor
                  onMention={mention}
                  sessionTitle={(() => {
                    const s = ordered.find((x) => x.id === activeId);
                    return s ? label(s) : null;
                  })()}
                />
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
            {ordered.length === 0 ? (
              <EmptyState title={t.empty}>
                {hasBackend() ? (
                  <>
                    <Button onClick={() => void open()}>{t.newTerminal}</Button>
                    <p className="m-0 font-mono text-[11px] text-ice/35">{t.emptyHint(keys)}</p>
                  </>
                ) : (
                  <p className="m-0 font-mono text-[11px] text-ice/40">{t.desktopOnly}</p>
                )}
              </EmptyState>
            ) : (
              ordered.map((s) => {
                const rect = rects.get(s.id);
                const isActive = s.id === activeId;
                return (
                  <div
                    key={s.id}
                    role="tabpanel"
                    aria-hidden={!rect}
                    // Las que no se ven van con `hidden` (display: none): xterm deja de dibujarlas,
                    // aunque sigan recibiendo salida. `TerminalView` ignora el tamaño 0.
                    className={`absolute ${rect ? "flex flex-col" : "hidden"} ${splitView ? "p-1" : ""}`}
                    style={rect ? pct(rect) : undefined}
                    onPointerDownCapture={() => !isActive && setActiveSession(s.id)}
                  >
                    <div
                      className={`flex min-h-0 flex-1 flex-col overflow-hidden transition-colors motion-reduce:transition-none ${
                        splitView
                          ? `rounded-lg border ${isActive ? "border-electric-400/60" : "border-navy-800"}`
                          : ""
                      }`}
                    >
                      {splitView && (
                        <PaneHeader
                          title={label(s)}
                          number={ordered.indexOf(s) + 1}
                          sessionId={s.id}
                          active={isActive}
                          onUnsplit={() => setLayout(removePane(splitView, s.id))}
                        />
                      )}
                      {/* Con los mismos extras que el lienzo: ajustes de Terminal y Apariencia,
                      portapapeles y avisos. */}
                      <div className="lenz-term relative min-h-0 flex-1 bg-navy-950 px-3 pt-2 pb-1">
                        <TerminalView
                          sessionId={s.id}
                          gpu={rect !== undefined}
                          active={isActive}
                          searchOpen={searchId === s.id}
                          focusSignal={isActive ? focusSignal : 0}
                          onSearchClose={() => {
                            setSearchId(null);
                            setFocusSignal((n) => n + 1);
                          }}
                          onExit={(code) => onExit(s, code)}
                          onReady={(term) =>
                            attachTerminalExtras(term, {
                              notify: showToast,
                              onAttention: () => onAttention(s.id),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {splitView && (
              <Splitters
                splitters={splitters(splitView)}
                area={() => areaRef.current?.getBoundingClientRect()}
                onResize={(path, ratio) => {
                  const current = useWorkspaceStore.getState().layout;
                  if (current) setLayout(setRatio(current, path, ratio));
                }}
              />
            )}

            {drag && (
              <DropPreview
                target={drag.target ? (rects.get(drag.target) ?? null) : null}
                zone={drag.zone}
                reorder={drag.reorderIndex !== null}
                number={drag.number}
                dot={tabColor(drag.sessionId).dot}
                title={drag.title}
                x={drag.x}
                y={drag.y}
              />
            )}

            {mascotOn && ordered.length > 0 && (
              <Mascot agents={mascotAgents} onGoTo={select} onNewTerminal={() => void open()} />
            )}

            <CanvasToast />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Cabecera de un panel en la vista dividida. */
function PaneHeader({
  title,
  number,
  sessionId,
  active,
  onUnsplit,
}: {
  title: string;
  number: number;
  sessionId: string;
  active: boolean;
  onUnsplit: () => void;
}) {
  const t = useT().terminal.split;
  const color = tabColor(sessionId);
  return (
    <div
      className={`flex h-6 flex-none items-center gap-1.5 border-b px-1 font-mono text-[11px] ${
        active
          ? "border-electric-400/30 bg-navy-900/80 text-ice"
          : "border-navy-800 bg-navy-975/80 text-ice/55"
      }`}
    >
      <span
        aria-hidden
        className={`ml-1 flex h-4 min-w-4 items-center justify-center rounded px-0.5 font-semibold text-[10px] text-navy-975 ${color.dot}`}
      >
        {number}
      </span>
      <span className="min-w-0 flex-1 truncate pl-1">{title}</span>
      <button
        type="button"
        aria-label={t.unsplit(title)}
        title={t.unsplitHint}
        onClick={onUnsplit}
        className="flex size-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/45 hover:bg-navy-800 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
      >
        ⤢
      </button>
    </div>
  );
}
