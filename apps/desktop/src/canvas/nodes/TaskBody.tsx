import { useState } from "react";
import { useCanvasStore } from "@/stores/canvas-store";
import type { TaskNodeData } from "../types";

type TaskBodyProps = {
  id: string;
  data: TaskNodeData;
  /** `big`: dentro del modo foco. */
  size?: "node" | "big";
};

/** Contenido de una tarea: título, avance y lista de subtareas. Se usa en el nodo y en el foco. */
export function TaskBody({ id, data, size = "node" }: TaskBodyProps) {
  const patchData = useCanvasStore((s) => s.patchData);
  const [draft, setDraft] = useState("");
  const done = data.items.filter((i) => i.done).length;
  const big = size === "big";

  const setItems = (items: TaskNodeData["items"]) => patchData(id, "task", { items });

  return (
    <div className={`nodrag flex cursor-default flex-col ${big ? "gap-3.5 p-5" : "gap-2.5 p-3"}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-[10.5px] text-ice/35">{data.code}</span>
        {data.items.length > 0 && (
          <span className="ml-auto font-mono text-[10.5px] text-ice/35">
            {done}/{data.items.length}
          </span>
        )}
      </div>
      <input
        className={`w-full rounded border-0 bg-transparent font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-electric-400 ${big ? "text-[22px]" : "text-sm"}`}
        value={data.title}
        aria-label="Título de la tarea"
        onChange={(e) => patchData(id, "task", { title: e.target.value })}
      />
      {data.items.length > 0 && (
        <div className="h-1 overflow-hidden rounded bg-ice/10">
          <i
            className="block h-full rounded bg-ok transition-[width]"
            style={{ width: `${(done / data.items.length) * 100}%` }}
          />
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {data.items.map((item) => (
          <li key={item.id}>
            <label
              className={`flex cursor-pointer items-start gap-2 leading-[1.4] ${big ? "text-sm" : "text-xs"} ${item.done ? "text-ice/35 line-through" : "text-ice/60"}`}
            >
              <input
                type="checkbox"
                className="mt-0.5 flex-none accent-ok"
                checked={item.done}
                onChange={() =>
                  setItems(data.items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)))
                }
              />
              {item.text}
            </label>
          </li>
        ))}
      </ul>
      <input
        className={`w-full border-0 border-navy-800 border-b border-dashed bg-transparent py-1 outline-none placeholder:text-ice/35 ${big ? "text-sm" : "text-xs"}`}
        placeholder="+ Subtarea (Enter)"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !draft.trim()) return;
          setItems([...data.items, { id: crypto.randomUUID(), text: draft.trim(), done: false }]);
          setDraft("");
        }}
      />
    </div>
  );
}
