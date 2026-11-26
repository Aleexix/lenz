import type { ButtonHTMLAttributes, ReactNode } from "react";

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> & {
  /** Nombre del botón: va en `aria-label` y, si no se pasa `title`, también en el tooltip. */
  label: string;
  /** `sm` 24px (barras y pestañas) · `md` 32px (cabeceras y modales). */
  size?: "sm" | "md";
  /** `danger` para cerrar o borrar: se pone rojo al pasar el mouse. */
  tone?: "ghost" | "danger";
  /** Encendido (p. ej. la vista o el panel que se está mostrando). */
  pressed?: boolean;
  children: ReactNode;
};

const sizes = { sm: "size-6 rounded-md", md: "size-8 rounded-lg" };
const tones = {
  ghost: "hover:bg-ice/10 hover:text-ice",
  danger: "hover:bg-err/15 hover:text-err",
};

/**
 * Botón de solo ícono, con el mismo hover, el mismo foco visible y la misma respuesta al
 * apretarlo en toda la app. Para botones con texto, `Button`.
 */
export function IconButton({
  label,
  size = "sm",
  tone = "ghost",
  pressed,
  title,
  className = "",
  type,
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type ?? "button"}
      aria-label={label}
      aria-pressed={pressed}
      title={title ?? label}
      className={`grid flex-none cursor-pointer place-items-center border-0 transition-[background-color,color,scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-electric-400 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none ${sizes[size]} ${pressed ? "bg-navy-800 text-ice" : `bg-transparent text-ice/70 ${tones[tone]}`} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
