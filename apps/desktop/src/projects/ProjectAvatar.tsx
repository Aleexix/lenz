import { ProjectSymbolIcon } from "./project-symbols";
import { DOT_GRID, dotIndex, iconBits, type Project, type ProjectIcon } from "./projects";

type ProjectAvatarProps = {
  /** Id del proyecto: de él sale el patrón de Ampollas. */
  id: string;
  color: string;
  icon: ProjectIcon;
  /** Lado en px. */
  size?: number;
  /** El proyecto a la vista: fondo lleno de su color. */
  filled?: boolean;
};

/** Ícono de un proyecto sobre su color: los puntos de Ampollas o un símbolo. */
export function ProjectAvatar({ id, color, icon, size = 32, filled = false }: ProjectAvatarProps) {
  const bits = iconBits(id, icon);
  return (
    <span
      aria-hidden
      className="grid flex-none place-items-center"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        color: filled
          ? "var(--color-navy-975)"
          : `color-mix(in oklab, ${color} 80%, var(--color-ice))`,
        background: filled ? color : `color-mix(in oklab, ${color} 16%, var(--color-navy-900))`,
        boxShadow: filled
          ? "none"
          : `inset 0 0 0 1px color-mix(in oklab, ${color} 22%, transparent)`,
      }}
    >
      {bits ? (
        <DotsGlyph bits={bits} size={Math.round(size * 0.7)} />
      ) : (
        icon.kind === "symbol" && (
          <ProjectSymbolIcon name={icon.name} size={Math.round(size * 0.52)} />
        )
      )}
    </span>
  );
}

/** Los 5×5 puntos de Ampollas: encendidos grandes, apagados chicos y tenues. */
export function DotsGlyph({ bits, size }: { bits: boolean[]; size: number }) {
  const dots = [];
  for (let row = 0; row < DOT_GRID; row++) {
    for (let col = 0; col < DOT_GRID; col++) {
      const lit = bits[dotIndex(row, col)] === true;
      dots.push(
        <circle
          key={`${row}-${col}`}
          cx={3.2 + col * 4.4}
          cy={3.2 + row * 4.4}
          r={lit ? 1.55 : 0.75}
          fill="currentColor"
          opacity={lit ? 1 : 0.28}
        />,
      );
    }
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {dots}
    </svg>
  );
}

export const avatarOf = (project: Project) => ({
  id: project.id,
  color: project.color,
  icon: project.icon,
});
