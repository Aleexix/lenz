import { type ReactNode, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { alertAttention } from "@/agents/alerts";
import { BrowserView } from "@/browser/BrowserView";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { showToast } from "@/stores/toast-store";
import { TerminalView } from "@/terminal/TerminalView";
import { attachTerminalExtras } from "@/terminal/terminal-extras";
import { MetricsBody } from "./nodes/MetricsNode";
import { KindBadge } from "./nodes/NodeWindow";
import { NoteBody } from "./nodes/NoteBody";
import { TaskBody } from "./nodes/TaskBody";
import { TimerBody } from "./nodes/TimerNode";
import { type ContentNode, isContent, isSquad, nodeTitle as titleOf } from "./types";
import { useTerminalIdentity } from "./use-terminal-identity";

/** Estado resumido de un nodo para la lista lateral. */
function dotOf(node: ContentNode) {
  if (node.type === "terminal") return node.data.exited ? "bg-ok" : "bg-electric-400";
  if (node.type === "task") {
    const { items } = node.data;
    return items.length > 0 && items.every((i) => i.done) ? "bg-ok" : "bg-ice/35";
  }
  if (node.type === "timer") return node.data.startedAt !== null ? "bg-electric-400" : "bg-ice/35";
  if (node.type === "metrics") return "bg-[#c792ff]";
  if (node.type === "browser") return "bg-electric-400";
  return "bg-warn";
}

/**
 * Modo foco: un nodo en grande sobre el lienzo, con la lista de sus vecinos (los de su grupo,
 * o todo el lienzo si no está en ninguno) para saltar entre ellos. Esc para volver.
 */
export function FocusView() {
  const t = useT();
  const focusId = useCanvasStore((s) => s.focusId);
  const setFocus = useCanvasStore((s) => s.setFocus);
  const node = useCanvasStore((s) => s.nodes.find((n) => n.id === s.focusId));
  const squad = useCanvasStore((s) =>
    s.nodes.find((n) => isSquad(n) && n.data.members.includes(s.focusId ?? "")),
  );
  const list = useCanvasStore(
    useShallow((s) => {
      const group = s.nodes.find((n) => isSquad(n) && n.data.members.includes(s.focusId ?? ""));
      const ids = group && isSquad(group) ? new Set(group.data.members) : null;
      return s.nodes.filter((n): n is ContentNode => isContent(n) && (!ids || ids.has(n.id)));
    }),
  );
  const markExited = useSessionsStore((s) => s.markExited);
  // Un navegador se abre junto a la terminal que lo usa (la conectada a él), para ver las dos.
  const agent = useCanvasStore((s) => {
    if (s.focusId === null || !s.focusId.startsWith("browser-")) return null;
    const edge = s.edges.find((e) => e.target === s.focusId || e.source === s.focusId);
    const other = edge && (edge.source === s.focusId ? edge.target : edge.source);
    const n = s.nodes.find((x) => x.id === other);
    return n?.type === "terminal" && !n.data.dormant ? n.data.sessionId : null;
  });

  useEffect(() => {
    if (!focusId) return;
    const onKey = (e: KeyboardEvent) => {
      // Dentro de la terminal, Esc es del programa (vim, el agente…), no del foco.
      // Y en la página de un navegador con el control tomado, es de la página.
      const inTerminal =
        e.target instanceof HTMLElement && e.target.closest(".xterm, .lenz-browser-page") !== null;
      if (e.key === "Escape" && !inTerminal) setFocus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusId, setFocus]);

  if (!node || !isContent(node)) return null;

  return (
    <div
      // Abajo queda espacio para el dock, que sigue a la vista sobre el foco.
      className="absolute inset-0 z-30 flex gap-3.5 bg-navy-975/92 p-[22px] pb-[78px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) setFocus(null);
      }}
    >
      <aside className="flex w-[236px] flex-none flex-col overflow-hidden rounded-xl border border-electric-400/30 bg-navy-950">
        <header className="flex items-center gap-[9px] border-electric-400/15 border-b px-3.5 py-[13px]">
          {squad && isSquad(squad) ? (
            <>
              <span
                className="size-3 flex-none rounded"
                style={{ background: squad.data.color }}
                aria-hidden
              />
              <b className="truncate font-semibold text-body">{squad.data.title}</b>
            </>
          ) : (
            <b className="truncate font-semibold text-body">Lienzo</b>
          )}
        </header>
        <ul className="m-0 flex flex-1 list-none flex-col gap-0.5 overflow-y-auto p-1.5">
          {list.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className={`flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2 py-[7px] text-left text-body ${n.id === node.id ? "border-electric-400/40 bg-navy-800 text-ice" : "border-transparent bg-transparent text-ice/60 hover:bg-navy-900 hover:text-ice"}`}
                onClick={() => setFocus(n.id)}
              >
                <Identity node={n}>
                  {(provider, title) => (
                    <>
                      <KindBadge kind={n.type} provider={provider} />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                    </>
                  )}
                </Identity>
                <span className={`size-[7px] flex-none rounded-full ${dotOf(n)}`} />
              </button>
            </li>
          ))}
        </ul>
        <footer className="flex items-center gap-1.5 border-electric-400/15 border-t px-3.5 py-2.5 text-caption text-ice/60">
          <kbd className="rounded border border-electric-400/30 bg-navy-950 px-[5px] font-mono text-caption">
            Esc
          </kbd>
          {t.canvas.focus.escHint}
        </footer>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-electric-400 bg-navy-900 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-electric-400)_25%,transparent)]">
        <header className="flex min-w-0 items-center gap-2 border-navy-800 border-b px-3 py-2.5 text-body">
          <Identity node={node}>
            {(provider, title) => (
              <>
                <KindBadge kind={node.type} provider={provider} />
                <span className="flex-none text-micro text-ice/60 uppercase tracking-[0.08em]">
                  {t.canvas.kinds[node.type]}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
              </>
            )}
          </Identity>
          <IconButton
            label={t.canvas.focus.close}
            title={t.canvas.focus.closeTitle}
            onClick={() => setFocus(null)}
          >
            <CloseIcon className="size-4" />
          </IconButton>
        </header>
        {node.type === "terminal" ? (
          <div className="lenz-term min-h-0 flex-1 bg-navy-950 p-3">
            <TerminalView
              key={node.id}
              sessionId={node.data.sessionId}
              onExit={(code) => markExited(node.data.sessionId, code)}
              onReady={(term) =>
                attachTerminalExtras(term, {
                  notify: showToast,
                  onAttention: () => alertAttention(node.data.sessionId),
                })
              }
            />
          </div>
        ) : node.type === "task" ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <TaskBody id={node.id} data={node.data} size="big" />
          </div>
        ) : node.type === "timer" ? (
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto">
            <TimerBody id={node.id} data={node.data} size="big" />
          </div>
        ) : node.type === "metrics" ? (
          <div className="mx-auto min-h-0 w-full max-w-[560px] flex-1 overflow-auto">
            <MetricsBody id={node.id} data={node.data} />
          </div>
        ) : node.type === "browser" ? (
          <div className="flex min-h-0 flex-1">
            {agent && (
              <div className="lenz-term min-h-0 w-[40%] flex-none border-navy-800 border-r bg-navy-950 p-3">
                <TerminalView
                  key={agent}
                  sessionId={agent}
                  onExit={(code) => markExited(agent, code)}
                  onReady={(term) =>
                    attachTerminalExtras(term, {
                      notify: showToast,
                      onAttention: () => alertAttention(agent),
                    })
                  }
                />
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <BrowserView key={node.id} id={node.id} size="big" />
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <NoteBody id={node.id} data={node.data} size="big" />
          </div>
        )}
      </section>
    </div>
  );
}

/** Logo y nombre de un nodo: en las terminales, los del agente que corre (como en el lienzo). */
function Identity({
  node,
  children,
}: {
  node: ContentNode;
  children: (provider: string | null, title: string) => ReactNode;
}) {
  const terminal = node.type === "terminal" ? node.data.sessionId : "";
  const identity = useTerminalIdentity(terminal, titleOf(node));
  return children(identity.provider, identity.title);
}
