import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";

/** Clases de los campos de texto y listas de Ajustes. */
export const fieldClass =
  "h-[34px] rounded-lg border border-navy-800 bg-navy-975 px-2.5 text-body text-ice outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ice/60 hover:border-ice/25 focus-visible:border-electric-400 focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-electric-400)_25%,transparent)] motion-reduce:transition-none";

type SectionHeaderProps = { title: string; description: string };

/** Título y bajada de una sección de Ajustes. */
export function SectionHeader({ title, description }: SectionHeaderProps) {
  return (
    <header className="mb-3">
      <h2 className="m-0 font-semibold text-lg">{title}</h2>
      <p className="m-0 mt-1 text-body text-ice/60">{description}</p>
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
        {description && <div className="mt-0.5 text-body text-ice/60">{description}</div>}
      </div>
      {children}
    </div>
  );
}

type ToggleProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
};

/** Interruptor de encendido/apagado. */
export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex h-6 w-[42px] flex-none items-center rounded-full border p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:outline-offset-2 disabled:opacity-40 ${checked ? "border-electric-400 bg-electric-600" : "border-electric-400/25 bg-navy-800"}`}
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
      className="m-0 flex min-w-0 gap-0.5 rounded-lg border border-electric-400/20 bg-navy-975 p-[3px]"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`rounded-md px-3 py-1.5 text-body transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "bg-navy-800 text-ice" : "text-ice/70 hover:text-ice"}`}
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
  const t = useT();
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={t.settings.less(label)}
        className={stepButton}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
      >
        −
      </button>
      <span className="min-w-[52px] text-center font-mono text-body" aria-live="polite">
        {format ? format(value) : value}
      </span>
      <button
        type="button"
        aria-label={t.settings.more(label)}
        className={stepButton}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
      >
        +
      </button>
    </div>
  );
}

type SelectOption = {
  value: string;
  label: string;
  /** Texto corto a la derecha, p. ej. el código del idioma. */
  hint?: string;
};

type SelectFieldProps = {
  id: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

const Chevron = ({ open }: { open: boolean }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={`size-3.5 flex-none text-electric-400 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M6 9l6 6 6-6" />
  </svg>
);

/**
 * Lista desplegable con el estilo de Lenz (la nativa del sistema no se puede pintar).
 * Teclado: flechas para moverse, Enter o Espacio para elegir, Esc para cerrar.
 */
export function SelectField({
  id,
  options,
  value,
  onChange,
  className = "w-[200px]",
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-option-${i}`;

  // Al abrir, el foco pasa a la lista para usar las flechas. Un clic fuera la cierra.
  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  const show = () => {
    setActive(selectedIndex);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const choose = (i: number) => {
    const option = options[i];
    if (option && option.value !== value) onChange(option.value);
    close();
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
    }
  };

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last,
    };
    const next = moves[e.key];
    if (next !== undefined) {
      e.preventDefault();
      setActive(next);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={onButtonKey}
        className={`${fieldClass} flex w-full cursor-pointer items-center gap-2 text-left transition-colors ${open ? "border-electric-400/70 bg-navy-900" : ""}`}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
        {selected?.hint && (
          <span className="font-mono text-caption text-ice/60">{selected.hint}</span>
        )}
        <Chevron open={open} />
      </button>

      {open && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={id}
          aria-activedescendant={optionId(active)}
          onKeyDown={onListKey}
          className="absolute top-[calc(100%+6px)] right-0 left-0 z-30 flex max-h-64 min-w-full flex-col gap-0.5 overflow-y-auto rounded-xl border border-electric-400/30 bg-navy-900 p-1 shadow-pop outline-none transition-[opacity,translate] duration-150 starting:-translate-y-1 starting:opacity-0 motion-reduce:transition-none"
        >
          {options.map((o, i) => {
            const isSelected = o.value === value;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado lo maneja la lista con aria-activedescendant
              <div
                key={o.value}
                id={optionId(i)}
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                onPointerEnter={() => setActive(i)}
                onClick={() => choose(i)}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-body ${i === active ? "bg-electric-400/12 text-ice" : "text-ice/70"}`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className={`size-3.5 flex-none text-electric-400 ${isSelected ? "" : "invisible"}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span className={`min-w-0 flex-1 truncate ${isSelected ? "font-medium" : ""}`}>
                  {o.label}
                </span>
                {o.hint && (
                  <span className="rounded border border-electric-400/25 px-1.5 py-px font-mono text-micro text-ice/60">
                    {o.hint}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
