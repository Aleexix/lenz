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
};

/**
 * Interruptor Terminal | Lienzo en el centro de la barra superior. Una pastilla se desliza bajo
 * la vista activa (solo se anima `translate`, y nada con `prefers-reduced-motion`).
 */
export function ViewSwitch({ views, view, onSelect }: ViewSwitchProps) {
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
        <SwitchButton key={v.id} item={v} on={v.id === view} onSelect={onSelect} />
      ))}
    </fieldset>
  );
}

function SwitchButton({
  item,
  on,
  onSelect,
}: {
  item: ViewItem;
  on: boolean;
  onSelect: (view: WorkspaceView) => void;
}) {
  const label = useT().workspace.views[item.id];
  const shortcut = useShortcutLabel(item.action);
  return (
    <button
      type="button"
      aria-pressed={on}
      title={`${label} (${shortcut})`}
      onClick={() => onSelect(item.id)}
      className={`relative z-[1] flex h-[26px] min-w-[104px] cursor-pointer items-center justify-center gap-[7px] rounded-[7px] border-0 bg-transparent px-3 font-medium text-[12.5px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none ${on ? "text-ice" : "text-ice/45 hover:text-ice/80"}`}
    >
      {item.icon}
      {label}
    </button>
  );
}
