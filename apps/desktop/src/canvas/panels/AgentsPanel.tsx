import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { sessionProvider } from "@/agents/session-provider";
import { useT } from "@/i18n/i18n";
import type { SessionInfo } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { StatusMark, TabIcon } from "@/terminal/TerminalTabs";
import { type TabStatus, tabStatus } from "@/terminal/tab-status";
import { isSquad } from "../types";
import { useTerminalIdentity } from "../use-terminal-identity";
import { PanelFrame } from "./PanelFrame";

/** Primero lo que te necesita, después lo que trabaja; lo quieto al final. */
const ORDER: Record<TabStatus | "none", number> = {
  needsInput: 0,
  working: 1,
  failed: 2,
  done: 3,
  none: 4,
};

type Row = { id: string; title: string; sessionId: string };
type Group = { id: string; title: string; color: string | null; rows: Row[] };

const statusOf = (sessions: SessionInfo[], sessionId: string) => {
  const session = sessions.find((s) => s.id === sessionId);
  return session ? tabStatus(session) : null;
};

/**
 * Las terminales del lienzo donde corre un agente (no las shells sueltas), con su estado y
 * agrupadas por squad. Responde de un vistazo qué agente te está esperando; el clic lleva el
 * lienzo hasta esa terminal.
 */
export function AgentsPanel({ onHide }: { onHide: () => void }) {
  const t = useT().canvas.agentsPanel;
  const reveal = useCanvasStore((s) => s.reveal);
  const sessions = useSessionsStore((s) => s.sessions);
  // Qué agente corre en cada sesión: lo mismo que decide el logo de la pestaña.
  const providers = useWorkspaceStore((s) => s.providers);
  const profiles = useSettingsStore((s) => s.settings.profiles);
  // Solo lo que el panel muestra: moverse por el lienzo no lo vuelve a pintar.
  const terminals = useCanvasStore(
    useShallow((s) =>
      s.nodes.flatMap((n) =>
        n.type === "terminal" ? [`${n.id}\u0000${n.data.sessionId}\u0000${n.data.title}`] : [],
      ),
    ),
  );
  const squads = useCanvasStore(
    useShallow((s) =>
      s.nodes.flatMap((n) =>
        isSquad(n)
          ? [`${n.id}\u0000${n.data.color}\u0000${n.data.title}\u0000${n.data.members}`]
          : [],
      ),
    ),
  );

  const groups = useMemo(() => {
    const hasAgent = (sessionId: string) => {
      const session = sessions.find((s) => s.id === sessionId);
      return session !== undefined && sessionProvider(session, providers, profiles) !== null;
    };
    const rows = new Map<string, Row>(
      terminals.flatMap((key) => {
        const [id = "", sessionId = "", title = ""] = key.split("\u0000");
        return hasAgent(sessionId) ? [[id, { id, sessionId, title }] as const] : [];
      }),
    );
    const byStatus = (a: Row, b: Row) =>
      ORDER[statusOf(sessions, a.sessionId) ?? "none"] -
      ORDER[statusOf(sessions, b.sessionId) ?? "none"];
    const placed = new Set<string>();
    const result: Group[] = [];
    for (const key of squads) {
      const [id = "", color = "", title = "", members = ""] = key.split("\u0000");
      const inside = members
        .split(",")
        .flatMap((m) => {
          const row = rows.get(m);
          return row && !placed.has(m) ? [row] : [];
        })
        .sort(byStatus);
      for (const row of inside) placed.add(row.id);
      if (inside.length > 0) result.push({ id, title, color, rows: inside });
    }
    const loose = [...rows.values()].filter((r) => !placed.has(r.id)).sort(byStatus);
    if (loose.length > 0) result.push({ id: "", title: t.ungrouped, color: null, rows: loose });
    return result;
  }, [terminals, squads, sessions, providers, profiles, t.ungrouped]);

  const all = groups.flatMap((g) => g.rows);
  const needs = all.filter((r) => statusOf(sessions, r.sessionId) === "needsInput").length;
  const working = all.filter((r) => statusOf(sessions, r.sessionId) === "working").length;

  return (
    <PanelFrame title={t.title} hideLabel={t.hide} onHide={onHide}>
      {all.length === 0 ? (
        <p className="m-0 p-4 text-center text-ice/60 text-xs leading-relaxed">{t.empty}</p>
      ) : (
        <>
          <p
            className={`m-0 flex shrink-0 items-center gap-2 border-navy-800 border-b px-3 py-2 text-caption ${needs > 0 ? "text-warn" : "text-ice/60"}`}
          >
            {needs === 0 && working === 0
              ? t.allQuiet
              : [needs > 0 && t.needs(needs), working > 0 && t.working(working)]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1 [scrollbar-width:thin]">
            {groups.map((group) => (
              <section key={group.id || "loose"} className="mb-1.5">
                <h3 className="m-0 flex items-center gap-1.5 px-2 pt-1.5 pb-1 font-semibold text-caption text-ice/50 uppercase tracking-[0.06em]">
                  {group.color && (
                    <span
                      aria-hidden
                      className="size-2 flex-none rounded-full"
                      style={{ background: group.color }}
                    />
                  )}
                  <span className="min-w-0 truncate">{group.title}</span>
                </h3>
                {group.rows.map((row) => (
                  <AgentRow
                    key={row.id}
                    row={row}
                    status={statusOf(sessions, row.sessionId)}
                    onClick={() => reveal(row.id)}
                  />
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </PanelFrame>
  );
}

function AgentRow({
  row,
  status,
  onClick,
}: {
  row: Row;
  status: TabStatus | null;
  onClick: () => void;
}) {
  const m = useT();
  const t = m.canvas.agentsPanel;
  const identity = useTerminalIdentity(row.sessionId, row.title);
  const name = identity.title || t.shell;
  return (
    <button
      type="button"
      title={t.goTo(name)}
      onClick={onClick}
      className={`flex h-[30px] w-full cursor-pointer items-center gap-2 rounded border-0 px-2 text-left text-body hover:bg-ice/[0.06] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400 ${status === "needsInput" ? "bg-warn/[0.07] text-ice" : "bg-transparent text-ice/85"}`}
    >
      <TabIcon provider={identity.provider} dim={status === null} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {/* Sin estado (una shell, o un agente que no informa): no se inventa uno. */}
      {status && (
        <>
          <span className="flex-none text-caption text-ice/50">{m.terminal.status[status]}</span>
          <StatusMark status={status} label={m.terminal.status[status]} />
        </>
      )}
    </button>
  );
}
