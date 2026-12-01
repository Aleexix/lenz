import { type ReactNode, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useT } from "@/i18n/i18n";
import { doneColumnIds, labColumnIds } from "@/settings/persistence";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSettingsStore } from "@/stores/settings-store";
import { PRIORITY, PRIORITY_ORDER, tagColor } from "../task-meta";
import type { TaskNodeData, TaskPriority } from "../types";
import { PanelFrame } from "./PanelFrame";
import { allTags, groupTasks, onCanvas, TASK_STATES, type TaskRow } from "./task-list";

/**
 * Todas las tareas del lienzo en una lista: en curso, pendientes y hechas, con su prioridad,
 * etiquetas y avance. Se filtra por prioridad o etiqueta; el clic lleva a la tarea.
 */
export function TasksPanel({ onHide }: { onHide: () => void }) {
  const m = useT();
  const t = m.canvas.tasksPanel;
  const reveal = useCanvasStore((s) => s.reveal);
  // Los datos de cada tarea (mismo objeto mientras no se edite): mover nodos no repinta.
  const datas = useCanvasStore(
    useShallow((s) => s.nodes.flatMap((n) => (n.type === "task" ? [n.data] : []))),
  );
  const ids = useCanvasStore(
    useShallow((s) => s.nodes.flatMap((n) => (n.type === "task" ? [n.id] : []))),
  );
  // Terminadas: las que están en una columna de cierre del tablero (ícono de check).
  const doneIds = useSettingsStore(useShallow((s) => doneColumnIds(s.settings.boardColumns)));
  // Las de laboratorio y las creadas solo para el tablero no son del lienzo.
  const labIds = useSettingsStore(useShallow((s) => labColumnIds(s.settings.boardColumns)));
  const [priority, setPriority] = useState<TaskPriority | null>(null);
  const [tag, setTag] = useState<string | null>(null);

  const tasks = useMemo<TaskRow[]>(
    () => datas.flatMap((data, i) => (onCanvas(data, labIds) ? [{ id: ids[i] ?? "", data }] : [])),
    [datas, ids, labIds],
  );
  const tags = useMemo(() => allTags(tasks), [tasks]);
  // Una etiqueta que ya no existe deja de filtrar.
  const activeTag = tag && tags.includes(tag) ? tag : null;
  const groups = useMemo(
    () => groupTasks(tasks, { priority, tag: activeTag }, doneIds),
    [tasks, priority, activeTag, doneIds],
  );
  const everything = groupTasks(tasks, { priority: null, tag: null }, doneIds);
  const open = everything.doing.length + everything.todo.length;
  const shown = TASK_STATES.reduce((n, s) => n + groups[s].length, 0);

  return (
    <PanelFrame title={t.title} hideLabel={t.hide} onHide={onHide}>
      {tasks.length === 0 ? (
        <p className="m-0 p-4 text-center text-ice/60 text-xs leading-relaxed">{t.empty}</p>
      ) : (
        <>
          <div className="flex shrink-0 flex-col gap-1.5 border-navy-800 border-b px-2 py-2">
            <p className="m-0 px-1 text-caption text-ice/60">
              {t.summary(open, everything.done.length)}
            </p>
            <fieldset className="m-0 flex flex-wrap gap-1 border-0 p-0">
              <legend className="sr-only">{t.filterPriority}</legend>
              <Chip active={priority === null} onClick={() => setPriority(null)}>
                {t.all}
              </Chip>
              {PRIORITY_ORDER.map((p) => (
                <Chip
                  key={p}
                  active={priority === p}
                  onClick={() => setPriority(priority === p ? null : p)}
                  dot={PRIORITY[p].color}
                >
                  {m.canvas.priority[p]}
                </Chip>
              ))}
            </fieldset>
            {tags.length > 0 && (
              <fieldset className="m-0 flex flex-wrap gap-1 border-0 p-0">
                <legend className="sr-only">{t.filterTag}</legend>
                {tags.map((name) => (
                  <Chip
                    key={name}
                    active={activeTag === name}
                    onClick={() => setTag(activeTag === name ? null : name)}
                    dot={tagColor(name)}
                  >
                    #{name}
                  </Chip>
                ))}
              </fieldset>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1 [scrollbar-width:thin]">
            {shown === 0 ? (
              <p className="m-0 p-4 text-center text-ice/60 text-xs">{t.noMatch}</p>
            ) : (
              TASK_STATES.map(
                (state) =>
                  groups[state].length > 0 && (
                    <section key={state} className="mb-1.5">
                      <h3 className="m-0 flex items-center gap-1.5 px-2 pt-1.5 pb-1 font-semibold text-caption text-ice/50 uppercase tracking-[0.06em]">
                        <span className="min-w-0 flex-1 truncate">{t.states[state]}</span>
                        <span className="font-mono font-normal">{groups[state].length}</span>
                      </h3>
                      {groups[state].map((task) => (
                        <TaskItem key={task.id} data={task.data} onClick={() => reveal(task.id)} />
                      ))}
                    </section>
                  ),
              )
            )}
          </div>
        </>
      )}
    </PanelFrame>
  );
}

function TaskItem({ data, onClick }: { data: TaskNodeData; onClick: () => void }) {
  const t = useT().canvas.tasksPanel;
  const done = data.items.filter((i) => i.done).length;
  const total = data.items.length;
  const complete = total > 0 && done === total;
  return (
    <button
      type="button"
      title={t.goTo(data.title)}
      onClick={onClick}
      className="flex w-full cursor-pointer gap-2 rounded border-0 bg-transparent px-2 py-1.5 text-left hover:bg-ice/[0.06] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
    >
      {/* Barra de la prioridad (el nombre va en el filtro y en la tarea). */}
      <span
        aria-hidden
        className="mt-0.5 w-[3px] flex-none self-stretch rounded-full"
        style={{ background: PRIORITY[data.priority].color }}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="flex-none font-mono text-caption text-ice/40">{data.code}</span>
          <span
            className={`min-w-0 truncate text-body ${complete ? "text-ice/50 line-through" : "text-ice/90"}`}
          >
            {data.title}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          {total > 0 ? (
            <>
              <span
                aria-hidden
                className="h-1 w-14 flex-none overflow-hidden rounded-full bg-ice/10"
              >
                <span
                  className={`block h-full rounded-full ${complete ? "bg-ok" : "bg-electric-400"}`}
                  style={{ width: `${(done / total) * 100}%` }}
                />
              </span>
              <span className="flex-none text-caption text-ice/50">{t.progress(done, total)}</span>
            </>
          ) : (
            <span className="flex-none text-caption text-ice/35">{t.noItems}</span>
          )}
          {data.tags.length > 0 && (
            <span className="flex min-w-0 gap-1 overflow-hidden">
              {data.tags.map((tag) => (
                <span key={tag} className="truncate text-caption" style={{ color: tagColor(tag) }}>
                  #{tag}
                </span>
              ))}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function Chip({
  active,
  onClick,
  dot,
  children,
}: {
  active: boolean;
  onClick: () => void;
  dot?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-caption focus-visible:outline-2 focus-visible:outline-electric-400 ${active ? "border-electric-400/60 bg-electric-400/15 text-ice" : "border-navy-800 bg-transparent text-ice/60 hover:text-ice"}`}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </button>
  );
}
