import { useEffect, useMemo, useRef, useState } from "react";
import { alertAttention } from "@/agents/alerts";
import { EmptyState } from "@/app/EmptyState";
import { CanvasToast } from "@/canvas/CanvasToast";
import { attachTerminalExtras } from "@/canvas/terminal-extras";
import { Button } from "@/components/ui/Button";
import { CloseIcon, PlusIcon, SearchIcon } from "@/components/ui/icons";
import { hasBackend, type SessionInfo } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { TerminalView } from "./TerminalView";

/** Últimas dos partes de una ruta, para mostrarla corta (`repos/lenz`). */
const shortPath = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join("/");

/** Vista Terminal: lista de sesiones a la izquierda y la sesión elegida en pestañas. */
export function TerminalScreen() {
  const sessions = useSessionsStore((s) => s.sessions);
  const createSession = useSessionsStore((s) => s.create);
  const closeSession = useSessionsStore((s) => s.close);
  const markExited = useSessionsStore((s) => s.markExited);
  const showToast = useCanvasStore((s) => s.showToast);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeId = useWorkspaceStore((s) => s.activeSessionId);
  const openSession = useWorkspaceStore((s) => s.openSession);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const pruneTabs = useWorkspaceStore((s) => s.pruneTabs);
  const [query, setQuery] = useState("");

  // Las pestañas siguen a las sesiones vivas. La primera vez que hay sesiones se abre una,
  // para no entrar a una pantalla vacía (después, cerrar todas las pestañas se respeta).
  const autoOpened = useRef(false);
  useEffect(() => {
    pruneTabs(sessions.map((s) => s.id));
    const first = sessions[0];
    if (!first || autoOpened.current) return;
    autoOpened.current = true;
    if (useWorkspaceStore.getState().tabs.length === 0) openSession(first.id);
  }, [sessions, pruneTabs, openSession]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q),
    );
  }, [sessions, query]);
  const running = filtered.filter((s) => !s.exited);
  const finished = filtered.filter((s) => s.exited);
  const active = sessions.find((s) => s.id === activeId) ?? null;

  const newSession = async () => {
    const session = await createSession();
    if (session) openSession(session.id);
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[290px] flex-none flex-col border-electric-400/15 border-r bg-navy-950">
        <div className="flex items-center gap-2 px-3.5 pt-3.5 pb-3">
          <h2 className="m-0 flex-1 font-semibold text-[15px] tracking-[-0.01em]">Sesiones</h2>
          <button
            type="button"
            disabled={!hasBackend()}
            className="flex cursor-pointer items-center gap-1 rounded-lg border-0 bg-electric-600 px-2.5 py-1.5 font-semibold text-[12.5px] text-white hover:bg-electric-400 disabled:cursor-default disabled:opacity-40"
            onClick={() => void newSession()}
          >
            <PlusIcon className="size-3.5 stroke-[2.4]" />
            Sesión
          </button>
        </div>
        <label className="mx-3.5 mb-2 flex items-center gap-2 rounded-lg border border-navy-800 px-2.5 py-2 text-ice/40 focus-within:border-electric-400/60">
          <SearchIcon className="size-3.5" />
          <input
            className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-ice outline-none placeholder:text-ice/40"
            placeholder="Buscar sesiones"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <SessionGroup
            label="Corriendo"
            sessions={running}
            activeId={activeId}
            onOpen={openSession}
          />
          <SessionGroup
            label="Terminadas"
            sessions={finished}
            activeId={activeId}
            onOpen={openSession}
          />
          {sessions.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-4 text-center text-ice/40 text-xs">Ninguna sesión coincide.</p>
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {tabs.length > 0 && (
          <div className="flex h-10 flex-none items-stretch overflow-x-auto border-electric-400/15 border-b bg-navy-975">
            {tabs.map((id) => {
              const session = sessions.find((s) => s.id === id);
              if (!session) return null;
              const on = id === activeId;
              return (
                <div
                  key={id}
                  className={`group flex max-w-[240px] flex-none items-center gap-2 border-electric-400/15 border-r pr-1.5 pl-3.5 text-[13px] ${on ? "bg-navy-950 text-ice shadow-[inset_0_2px_0_var(--color-electric-400)]" : "text-ice/55 hover:text-ice"}`}
                >
                  <button
                    type="button"
                    className="flex min-w-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-inherit"
                    onClick={() => openSession(id)}
                  >
                    <StatusDot exited={session.exited} />
                    <span className="truncate">{session.title}</span>
                  </button>
                  <button
                    type="button"
                    className="grid size-5 flex-none cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-ice/40 opacity-0 hover:bg-ice/10 hover:text-ice group-hover:opacity-100"
                    title="Cerrar pestaña (la sesión sigue viva)"
                    aria-label="Cerrar pestaña"
                    onClick={() => closeTab(id)}
                  >
                    <CloseIcon className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {active ? (
          <>
            <header className="flex flex-none items-center gap-3 border-electric-400/15 border-b px-5 py-3">
              <h1 className="m-0 truncate font-semibold text-base tracking-[-0.01em]">
                {active.title}
              </h1>
              <span
                className="truncate rounded-md border border-navy-800 px-2 py-0.5 font-mono text-[11.5px] text-ice/60"
                title={active.cwd}
              >
                {shortPath(active.cwd) || active.cwd}
              </span>
              <span
                className={`flex-none rounded-md border px-2 py-0.5 font-mono text-[11px] ${active.exited ? "border-ok/45 text-ok" : "border-electric-400/45 text-electric-400"}`}
              >
                {active.exited
                  ? `terminó${active.exitCode === null ? "" : ` · código ${active.exitCode}`}`
                  : "corriendo"}
              </span>
              <button
                type="button"
                className="ml-auto flex-none cursor-pointer rounded-lg border border-navy-800 bg-transparent px-2.5 py-1 text-[12px] text-ice/60 hover:border-err/60 hover:text-err"
                title="Termina el proceso de la sesión"
                onClick={() => void closeSession(active.id)}
              >
                Cerrar sesión
              </button>
            </header>
            {/* La terminal ocupa el resto; se vuelve a montar al cambiar de sesión.
                Con los mismos extras que el lienzo: ajustes de Terminal y Apariencia, portapapeles y avisos. */}
            <div className="lenz-term relative min-h-0 flex-1 bg-navy-950 px-4 pt-3 pb-2">
              <TerminalView
                key={active.id}
                sessionId={active.id}
                onExit={(code) => markExited(active.id, code)}
                onReady={(term) =>
                  attachTerminalExtras(term, {
                    notify: showToast,
                    onAttention: () => alertAttention(active.id),
                  })
                }
              />
              <CanvasToast />
            </div>
          </>
        ) : (
          <div className="relative min-h-0 flex-1">
            <EmptyState title="No hay ninguna sesión abierta">
              {hasBackend() ? (
                <Button onClick={() => void newSession()}>Nueva sesión</Button>
              ) : (
                <p className="m-0 font-mono text-[11px] text-ice/40">
                  Las sesiones necesitan la app de escritorio (pnpm dev).
                </p>
              )}
            </EmptyState>
          </div>
        )}
      </section>
    </div>
  );
}

type SessionGroupProps = {
  label: string;
  sessions: SessionInfo[];
  activeId: string | null;
  onOpen: (id: string) => void;
};

function SessionGroup({ label, sessions, activeId, onOpen }: SessionGroupProps) {
  if (sessions.length === 0) return null;
  return (
    <section className="mt-2">
      <h3 className="m-0 px-2 pt-2 pb-1.5 font-medium font-mono text-[10.5px] text-ice/40 uppercase tracking-[0.12em]">
        {label}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {sessions.map((s) => {
          const on = s.id === activeId;
          return (
            <li key={s.id}>
              <button
                type="button"
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] border px-2 py-2 text-left ${on ? "border-electric-400/50 bg-navy-900" : "border-transparent bg-transparent hover:bg-navy-900/60"}`}
                onClick={() => onOpen(s.id)}
              >
                <span className="grid size-[30px] flex-none place-items-center rounded-lg border border-navy-800 font-mono text-[10px] text-electric-400">
                  &gt;_
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] text-ice">{s.title}</span>
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-ice/45">
                    <StatusDot exited={s.exited} />
                    <span className={s.exited ? "text-ok" : "text-electric-400"}>
                      {s.exited ? "terminó" : "corriendo"}
                    </span>
                    <span className="truncate">· {shortPath(s.cwd)}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StatusDot({ exited }: { exited: boolean }) {
  return (
    <span
      aria-hidden
      className={`size-1.5 flex-none rounded-full ${exited ? "bg-ok" : "bg-electric-400"}`}
    />
  );
}
