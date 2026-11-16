import type { ReactNode } from "react";

/** Clases de los campos de texto y listas de Ajustes. */
export const fieldClass =
  "h-[34px] rounded-lg border border-electric-400/25 bg-navy-975 px-2.5 text-[13px] text-ice hover:border-electric-400/50 focus-visible:outline-2 focus-visible:outline-electric-400";

type SectionHeaderProps = { title: string; description: string };

/** Título y bajada de una sección de Ajustes. */
export function SectionHeader({ title, description }: SectionHeaderProps) {
  return (
    <header className="mb-3">
      <h2 className="m-0 font-semibold text-lg">{title}</h2>
      <p className="m-0 mt-1 text-[13px] text-ice/60">{description}</p>
    </header>
  );
}

type SettingRowProps = {
  label: string;
  description?: string;
  /** Id del control, para que la etiqueta lo enfoque al hacer clic. */
  htmlFor?: string;
  children: ReactNode;
};

/** Fila de un ajuste: etiqueta y descripción a la izquierda, control a la derecha. */
export function SettingRow({ label, description, htmlFor, children }: SettingRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-electric-400/10 border-b py-4 last:border-b-0">
      <div className="min-w-0 flex-[1_1_280px]">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="font-medium text-sm">
            {label}
          </label>
        ) : (
          <div className="font-medium text-sm">{label}</div>
        )}
        {description && <div className="mt-0.5 text-[12.5px] text-ice/60">{description}</div>}
      </div>
      {children}
    </div>
  );
}

type ToggleProps = { checked: boolean; onChange: (checked: boolean) => void; label: string };

/** Interruptor de encendido/apagado. */
export function Toggle({ checked, onChange, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`flex h-6 w-[42px] flex-none items-center rounded-full border p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 ${checked ? "border-electric-400 bg-electric-600" : "border-electric-400/25 bg-navy-800"}`}
    >
      <span
        className={`block size-[18px] rounded-full transition-transform motion-reduce:transition-none ${checked ? "translate-x-[18px] bg-white" : "bg-ice/75"}`}
      />
    </button>
  );
}

type SegmentedProps<T extends string> = {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
};

/** Grupo de botones donde solo uno queda elegido. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<T>) {
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 gap-0.5 rounded-[9px] border border-electric-400/20 bg-navy-975 p-[3px]"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`rounded-md px-3 py-1.5 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "bg-navy-800 text-white" : "text-ice/70 hover:text-ice"}`}
          >
            {o.label}
          </button>
        );
      })}
    </fieldset>
  );
}

type StepperProps = {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Texto visible del valor, p. ej. `13px`. */
  format?: (value: number) => string;
  onChange: (value: number) => void;
  label: string;
};

const stepButton =
  "grid size-[34px] place-items-center rounded-lg border border-navy-800 text-ice/85 hover:bg-navy-800 hover:text-ice disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-electric-400";

/** Número con botones de menos y más. */
export function Stepper({ value, min, max, step = 1, format, onChange, label }: StepperProps) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={`${label}: menos`}
        className={stepButton}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
      >
        −
      </button>
      <span className="min-w-[52px] text-center font-mono text-[13px]" aria-live="polite">
        {format ? format(value) : value}
      </span>
      <button
        type="button"
        aria-label={`${label}: más`}
        className={stepButton}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
      >
        +
      </button>
    </div>
  );
}

type SelectFieldProps = {
  id: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

/** Lista desplegable nativa con el estilo de Lenz. */
export function SelectField({
  id,
  options,
  value,
  onChange,
  className = "w-[200px]",
}: SelectFieldProps) {
  return (
    <div className={`relative ${className}`}>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${fieldClass} w-full cursor-pointer appearance-none pr-8`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-navy-900">
            {o.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-electric-400"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </div>
  );
}
