import { initials, PROJECT_SYMBOLS, type Project, type ProjectIcon } from "./projects";

type ProjectAvatarProps = {
  name: string;
  color: string;
  icon: ProjectIcon;
  /** Lado en px. */
  size?: number;
  /** El proyecto a la vista: fondo lleno de su color. */
  filled?: boolean;
};

/** Ícono de un proyecto: iniciales o un símbolo sobre su color. */
export function ProjectAvatar({
  name,
  color,
  icon,
  size = 36,
  filled = false,
}: ProjectAvatarProps) {
  const fg = filled ? "var(--color-navy-975)" : color;
  return (
    <span
      aria-hidden
      className="grid flex-none place-items-center font-bold tracking-[-0.02em] transition-[background,color,border-radius] duration-150 motion-reduce:transition-none"
      style={{
        width: size,
        height: size,
        borderRadius: filled ? size * 0.3 : size * 0.36,
        color: fg,
        background: filled ? color : `color-mix(in srgb, ${color} 17%, var(--color-navy-900))`,
        fontSize: size * 0.36,
      }}
    >
      {icon.kind === "symbol" ? (
        <svg
          width={size * 0.5}
          height={size * 0.5}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={PROJECT_SYMBOLS[icon.name]} />
        </svg>
      ) : (
        initials(name)
      )}
    </span>
  );
}

export const avatarOf = (project: Project) => ({
  name: project.name,
  color: project.color,
  icon: project.icon,
});
