import type { CSSProperties } from "react";
import type { ScreenRun, ScreenSnapshot } from "./screen-snapshot";

const styleOf = (run: ScreenRun): CSSProperties | undefined => {
  if (!run.fg && !run.bg && !run.bold && !run.dim && !run.italic && !run.underline) return;
  return {
    color: run.fg,
    background: run.bg,
    fontWeight: run.bold ? 700 : undefined,
    opacity: run.dim ? 0.5 : undefined,
    fontStyle: run.italic ? "italic" : undefined,
    textDecoration: run.underline ? "underline" : undefined,
  };
};

/** La última pantalla de una terminal, con sus colores, sin xterm (vista previa liviana). */
export function ScreenPreview({
  screen,
  className,
}: {
  screen: ScreenSnapshot;
  className?: string;
}) {
  return (
    <pre aria-hidden className={className}>
      {screen.map((line, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: las líneas son fijas, nunca se reordenan.
        <div key={row}>
          {line.length === 0
            ? " "
            : line.map((run, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: ídem.
                <span key={i} style={styleOf(run)}>
                  {run.text}
                </span>
              ))}
        </div>
      ))}
    </pre>
  );
}
