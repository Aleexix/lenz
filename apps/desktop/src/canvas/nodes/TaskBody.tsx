import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { useCanvasStore } from "@/stores/canvas-store";
import { PRIORITY, PRIORITY_ORDER, tagColor } from "../task-meta";
import type { TaskNodeData } from "../types";

type TaskBodyProps = {
  id: string;
  data: TaskNodeData;
  /** `big`: dentro del modo foco. */
  size?: "node" | "big";
};

/**
 * Contenido de una tarea: prioridad, título, detalle, etiquetas y subtareas con su avance.
 * Se usa en el nodo y en el modo foco.
 */
export function TaskBody({ id, data, size = "node" }: TaskBodyProps) {
  const t = useT();
  const patchData = useCanvasStore((s) => s.patchData);
  const [draft, setDraft] = useState("");
  const done = data.items.filter((i) => i.done).length;
  const big = size === "big";
  const priority = PRIORITY[data.priority];

  const patch = (value: Partial<TaskNodeData>) => patchData(id, "task", value);
  const nextPriority = () => {
    const i = PRIORITY_ORDER.indexOf(data.priority);
    patch({ priority: PRIORITY_ORDER[(i + 1) % PRIORITY_ORDER.length] ?? "medium" });
  };

  return (
    <div className={`nodrag flex cursor-default flex-col ${big ? "gap-4 p-5" : "gap-2.5 p-3"}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-caption text-ice/60">{data.code}</span>
        <button
          type="button"
          title={t.canvas.task.changePriority}
          className="flex items-center gap-1.5 rounded-full border px-2 py-px text-micro transition-colors"
          style={{
            color: priority.color,
            borderColor: `color-mix(in srgb, ${priority.color} 45%, transparent)`,
            background: `color-mix(in srgb, ${priority.color} 10%, transparent)`,
          }}
          onClick={nextPriority}
        >
          <PriorityBars level={priority.level} />
          {t.canvas.priority[data.priority]}
        </button>
        {data.items.length > 0 && (
          <span className="ml-auto font-mono text-caption text-ice/60">
            {done}/{data.items.length}
          </span>
        )}
      </div>

      <input
        className={`w-full rounded border-0 bg-transparent font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-electric-400 ${big ? "text-[22px]" : "text-sm"}`}
        value={data.title}
        aria-label={t.canvas.task.titleLabel}
        onChange={(e) => patch({ title: e.target.value })}
      />

      <Description
        value={data.description}
        big={big}
        onChange={(description) => patch({ description })}
      />

      <Tags tags={data.tags} big={big} onChange={(tags) => patch({ tags })} />

      {data.items.length > 0 && (
        <div className="h-1 overflow-hidden rounded bg-ice/10">
          <i
            className="block h-full origin-left rounded bg-ok transition-transform duration-300 motion-reduce:transition-none"
            style={{ transform: `scaleX(${done / data.items.length})` }}
          />
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {data.items.map((item) => (
          <li key={item.id}>
            <label
              className={`flex items-start gap-2 leading-[1.4] ${big ? "text-sm" : "text-xs"} ${item.done ? "text-ice/60 line-through" : "text-ice/60"}`}
            >
              <input
                type="checkbox"
                className="mt-0.5 flex-none accent-ok"
                checked={item.done}
                onChange={() =>
                  patch({
                    items: data.items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)),
                  })
                }
              />
              {item.text}
            </label>
          </li>
        ))}
      </ul>
      <input
        className={`w-full border-0 border-navy-800 border-b border-dashed bg-transparent py-1 outline-none focus:border-solid focus:border-electric-400 placeholder:text-ice/60 ${big ? "text-sm" : "text-xs"}`}
        placeholder={t.canvas.task.subtaskPlaceholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !draft.trim()) return;
          patch({
            items: [...data.items, { id: crypto.randomUUID(), text: draft.trim(), done: false }],
          });
          setDraft("");
        }}
      />
    </div>
  );
}

/** Tres barritas, más llenas cuanto más alta la prioridad. */
function PriorityBars({ level }: { level: number }) {
  return (
    <span aria-hidden className="flex items-end gap-px">
      {[1, 2, 3].map((n) => (
        <i
          key={n}
          className="block w-[3px] rounded-[1px] bg-current"
          style={{ height: 3 + n * 2, opacity: n <= level ? 1 : 0.25 }}
        />
      ))}
    </span>
  );
}

type DescriptionProps = { value: string; big: boolean; onChange: (value: string) => void };

/** Alto máximo del detalle abierto en el nodo; más allá, scroll. */
const EXPANDED_PX = 240;

const BOX =
  "w-full rounded-lg border bg-ice/[0.04] px-2.5 py-2 leading-[1.5] text-ice/70 outline-none";

/**
 * Detalle de la tarea. En el nodo se lee como texto: largo, muestra tres líneas completas
 * terminadas en "…" y un "Ver más"; con un clic se edita. En el modo foco se edita directo.
 */
function Description({ value, big, onChange }: DescriptionProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const previewRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  // ¿El texto no entra en tres líneas? Entonces hace falta "Ver más".
  // biome-ignore lint/correctness/useExhaustiveDependencies: se mide al cambiar el texto
  useLayoutEffect(() => {
    const el = previewRef.current;
    if (el && !expanded) setClamped(el.scrollHeight > el.clientHeight + 1);
  }, [value, expanded, editing]);

  // Al pasar a editar, el cursor queda al final del texto.
  useEffect(() => {
    const el = editorRef.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  // El editor crece con el texto (en el nodo, hasta EXPANDED_PX).
  // biome-ignore lint/correctness/useExhaustiveDependencies: se recalcula al cambiar el texto
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${big ? el.scrollHeight : Math.min(el.scrollHeight, EXPANDED_PX)}px`;
  }, [value, editing, big]);

  if (big || editing || !value) {
    return (
      <textarea
        ref={editorRef}
        rows={1}
        value={value}
        placeholder={t.canvas.task.detailPlaceholder}
        aria-label={t.canvas.task.detailLabel}
        className={`nowheel lenz-scroll resize-none overflow-y-auto border-transparent placeholder:text-ice/60 hover:border-navy-800 focus:border-electric-400/50 ${BOX} ${big ? "max-h-[45vh] text-ui" : "text-xs"}`}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        ref={previewRef}
        type="button"
        title={t.canvas.task.clickToEdit}
        className={`nowheel lenz-scroll cursor-text whitespace-pre-wrap break-words text-left text-xs border-transparent hover:border-navy-800 ${BOX} ${expanded ? "overflow-y-auto" : "line-clamp-3 overflow-hidden"}`}
        style={expanded ? { maxHeight: EXPANDED_PX } : undefined}
        onClick={() => setEditing(true)}
      >
        {value}
      </button>
      {(clamped || expanded) && (
        <button
          type="button"
          className="flex items-center gap-1 border-0 bg-transparent p-0 text-caption text-electric-400/80 hover:text-electric-400"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? t.canvas.task.showLess : t.canvas.task.showMore}
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            aria-hidden="true"
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}

type TagsProps = { tags: string[]; big: boolean; onChange: (tags: string[]) => void };

/** Etiquetas de color: se agregan escribiendo y Enter, se quitan con su ×. */
function Tags({ tags, big, onChange }: TagsProps) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const add = () => {
    const tag = draft.trim().toLowerCase().replace(/\s+/g, "-");
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className={`group/tag flex items-center gap-1 rounded-md py-0.5 pr-1 pl-2 ${big ? "text-small" : "text-caption"}`}
          style={
            {
              color: tagColor(tag),
              background: `color-mix(in srgb, ${tagColor(tag)} 14%, transparent)`,
            } as CSSProperties
          }
        >
          #{tag}
          <button
            type="button"
            aria-label={t.canvas.task.removeTag(tag)}
            className="grid size-3.5 place-items-center rounded border-0 bg-transparent p-0 text-current leading-none opacity-50 hover:opacity-100"
            onClick={() => onChange(tags.filter((t) => t !== tag))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={t.canvas.task.tagPlaceholder}
        aria-label={t.canvas.task.newTag}
        size={Math.max(8, draft.length + 1)}
        className={`min-w-0 border-0 bg-transparent py-0.5 text-ice/70 outline-none focus:shadow-[0_1px_0_var(--color-electric-400)] placeholder:text-ice/60 ${big ? "text-small" : "text-caption"}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && tags.length > 0) {
            onChange(tags.slice(0, -1));
          }
        }}
      />
    </div>
  );
}
