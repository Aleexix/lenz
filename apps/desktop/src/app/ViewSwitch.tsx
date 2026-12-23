import type { ReactNode } from "react";
import { useT } from "@/i18n/i18n";
import type { ShortcutAction } from "@/lib/shortcuts";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import type { WorkspaceView } from "@/stores/workspace-store";

export type ViewItem = { id: WorkspaceView; action: ShortcutAction; icon: ReactNode };

type ViewSwitchProps = {
  views: ViewItem[];
  view: WorkspaceView;
  onSelect: (view: WorkspaceView) => void;
  /** Número sobre una vista (p. ej. los chats que te necesitan o terminaron). */
  badges?: Partial<Record<WorkspaceView, number>>;
};

/**
 * Interruptor Terminal | Lienzo en el centro de la barra superior. Una pastilla se desliza bajo
 * la vista activa (solo se anima `translate`, y nada con `prefers-reduced-motion`).
 */
export function ViewSwitch({ views, view, onSelect, badges = {} }: ViewSwitchProps) {
  const t = useT();
  const index = Math.max(
    0,
    views.findIndex((v) => v.id === view),
  );
  return (
    <fieldset
      aria-label={t.workspace.nav}
      className="relative m-0 grid rounded-[10px] border border-navy-800 bg-navy-950 p-[3px]"
      style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute top-[3px] bottom-[3px] left-[3px] rounded-[7px] bg-navy-800 shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-[translate] duration-[280ms] ease-[cubic-bezier(0.3,0.7,0.2,1)] motion-reduce:transition-none"
        style={{
          width: `calc((100% - 6px) / ${views.length})`,
          translate: `${index * 100}% 0`,
        }}
      />
      {views.map((v) => (
        <SwitchButton
          key={v.id}
          item={v}
          on={v.id === view}
          onSelect={onSelect}
          badge={badges[v.id] ?? 0}
        />
      ))}
    </fieldset>
  );
}

function SwitchButton({
  item,
  on,
  onSelect,
  badge,
}: {
  item: ViewItem;
  on: boolean;
  onSelect: (view: WorkspaceView) => void;
  badge: number;
}) {
  const t = useT();
  const label = t.workspace.views[item.id];
  const shortcut = useShortcutLabel(item.action);
  return (
    <button
      type="button"
      aria-pressed={on}
      title={`${label} (${shortcut})`}
      aria-label={badge > 0 ? t.workspace.withBadge(label, badge) : undefined}
      onClick={() => onSelect(item.id)}
      className={`relative z-[1] flex h-[26px] min-w-[104px] cursor-pointer items-center justify-center gap-[7px] rounded-[7px] border-0 bg-transparent px-3 font-medium text-body transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${on ? "text-ice" : "text-ice/60 hover:text-ice/85"}`}
    >
      {item.icon}
      {label}
      {badge > 0 && (
        <span
          aria-hidden
          className="lenz-chat-in grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 font-semibold text-[10px] text-navy-975 tabular-nums"
        >
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </button>
  );
}
