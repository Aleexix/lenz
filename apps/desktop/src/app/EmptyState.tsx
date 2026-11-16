import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  children?: ReactNode;
};

/** Mensaje centrado sobre una vista vacía. */
export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="pointer-events-auto flex flex-col items-center gap-4 text-center">
        <p className="font-mono text-sm text-ice/80">{title}</p>
        {children}
      </div>
    </div>
  );
}
