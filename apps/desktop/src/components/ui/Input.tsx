import type { InputHTMLAttributes } from "react";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
  /** `sm` 28px (dentro de menús y filas) · `md` 34px (formularios). */
  size?: "sm" | "md";
};

const sizes = { sm: "h-7 px-2", md: "h-[34px] px-2.5" };

/**
 * Campo de texto base: el mismo borde, el mismo foco (borde y anillo del acento) y el mismo
 * placeholder legible en toda la app. Lleva `aria-label` o un `<label>` asociado.
 */
export function Input({ size = "md", className = "", type, ...props }: InputProps) {
  return (
    <input
      type={type ?? "text"}
      className={`min-w-0 rounded-lg border border-navy-800 bg-navy-975 text-body text-ice outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ice/60 hover:border-ice/25 focus:border-electric-400 focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-electric-400)_25%,transparent)] disabled:opacity-50 motion-reduce:transition-none ${sizes[size]} ${className}`}
      {...props}
    />
  );
}
