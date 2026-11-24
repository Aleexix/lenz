import { useEffect, useState } from "react";
import { useT } from "@/i18n/i18n";
import { gitFileDiff, hasBackend } from "@/lib/ipc";
import { allAdded, type DiffLine, parseUnifiedDiff } from "./unified-diff";

type Load = { status: "loading" } | { status: "ready"; lines: DiffLine[] } | { status: "error" };

/**
 * Cambios del archivo desde el último commit, línea por línea (solo lectura). Un archivo nuevo, sin
 * historia en git, aparece entero como agregado. Se vuelve a pedir cuando el archivo cambia.
 */
export function DiffView({
  path,
  text,
  isNew,
  modified,
  fontSize,
}: {
  path: string;
  /** Texto actual del archivo (para los archivos nuevos). */
  text: string;
  /** Sin historia en git (nuevo o recién agregado). */
  isNew: boolean;
  /** Fecha de modificación: al guardar, el diff se actualiza. */
  modified: number | null;
  fontSize: number;
}) {
  const t = useT().explorer.diff;
  const [load, setLoad] = useState<Load>({ status: "loading" });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `modified` pide el diff de nuevo al guardar.
  useEffect(() => {
    if (!hasBackend()) {
      setLoad({ status: "ready", lines: isNew ? allAdded(text) : [] });
      return;
    }
    let live = true;
    gitFileDiff(path)
      .then((diff) => {
        if (!live) return;
        const lines = parseUnifiedDiff(diff);
        setLoad({ status: "ready", lines: lines.length === 0 && isNew ? allAdded(text) : lines });
      })
      .catch(() => live && setLoad({ status: "error" }));
    return () => {
      live = false;
    };
  }, [path, modified, isNew]);

  if (load.status !== "ready") {
    return (
      <p className="m-0 flex flex-1 items-center justify-center p-6 text-[13px] text-ice/60">
        {load.status === "loading" ? t.loading : t.failed}
      </p>
    );
  }
  if (load.lines.length === 0) {
    return (
      <p className="m-0 flex flex-1 items-center justify-center p-6 text-[13px] text-ice/60">
        {t.none}
      </p>
    );
  }
  return (
    <div className="min-w-0 flex-1 overflow-auto overscroll-contain py-2">
      <table
        aria-label={t.label}
        className="border-collapse font-mono leading-[1.6]"
        style={{ fontSize }}
      >
        <tbody>
          {load.lines.map((line, i) => (
            <DiffRow
              // Las líneas no se reordenan: el índice identifica bien cada una.
              // biome-ignore lint/suspicious/noArrayIndexKey: lista fija por cada diff.
              key={i}
              line={line}
              labels={t}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ROW: Record<DiffLine["kind"], string> = {
  add: "bg-ok/12",
  del: "bg-err/12",
  ctx: "",
  hunk: "bg-navy-900 text-ice/60",
};

function DiffRow({
  line,
  labels,
}: {
  line: DiffLine;
  labels: ReturnType<typeof useT>["explorer"]["diff"];
}) {
  const sign = line.kind === "add" ? "+" : line.kind === "del" ? "−" : "";
  const num =
    "w-[3.25rem] min-w-[3.25rem] select-none pr-2 text-right align-top text-ice/60 tabular-nums";
  return (
    <tr className={`text-ice ${ROW[line.kind]}`}>
      <td className={num}>{line.old ?? ""}</td>
      <td className={num}>{line.new ?? ""}</td>
      <td
        aria-label={
          line.kind === "add" ? labels.added : line.kind === "del" ? labels.removed : undefined
        }
        className={`w-6 min-w-6 select-none text-center align-top ${line.kind === "add" ? "text-ok" : line.kind === "del" ? "text-err" : ""}`}
      >
        {sign}
      </td>
      <td className="whitespace-pre pr-4 align-top">
        {line.kind === "hunk" ? `@@ ${line.text}` : line.text || " "}
      </td>
    </tr>
  );
}
