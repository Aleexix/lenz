import { Fragment, type ReactNode } from "react";
import { useT } from "@/i18n/i18n";
import type { NotesGroup } from "./release-notes";

/** Texto de una viñeta: lo que va entre comillas invertidas se muestra como código. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code
        // biome-ignore lint/suspicious/noArrayIndexKey: las partes de un texto fijo no cambian.
        key={i}
        className="rounded bg-navy-800 px-1 py-px font-mono text-[0.92em] text-ice"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: ídem.
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Las novedades de una versión, por grupos (Nuevo, Mejoras, Arreglos). */
export function ReleaseNotesList({ groups }: { groups: NotesGroup[] }) {
  const t = useT().app.releaseNotes;
  return (
    <div className="flex flex-col gap-2.5">
      {groups.map((group, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: los grupos de una versión no cambian.
        <div key={i} className="flex flex-col gap-1">
          {group.title && (
            <div className="font-semibold text-caption text-electric-400 uppercase tracking-wide">
              {t.groups[group.title] ?? group.title}
            </div>
          )}
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {group.items.map((item) => (
              <li key={item} className="relative pl-3.5 text-ice/85 text-small leading-snug">
                <span
                  aria-hidden
                  className="absolute top-[0.55em] left-0.5 size-1 rounded-full bg-ice/50"
                />
                {inline(item)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
