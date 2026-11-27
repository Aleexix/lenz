import type { ReactNode } from "react";

/** Marco común de los paneles laterales del lienzo: título, acciones y "Ocultar". */
export function PanelFrame({
  title,
  hideLabel,
  onHide,
  actions,
  children,
}: {
  title: string;
  hideLabel: string;
  onHide: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className="flex h-full w-full select-none flex-col border-navy-800 border-r bg-navy-975"
    >
      <header className="flex h-[34px] shrink-0 items-center gap-0.5 border-navy-800 border-b pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-semibold text-body text-ice">{title}</span>
        {actions}
        <button
          type="button"
          aria-label={hideLabel}
          title={hideLabel}
          onClick={onHide}
          className="flex size-6 flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:outline-2 focus-visible:outline-electric-400"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 3.5L5.5 8l4.5 4.5" />
          </svg>
        </button>
      </header>
      {children}
    </aside>
  );
}
