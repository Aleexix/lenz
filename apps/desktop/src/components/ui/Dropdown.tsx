import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export type DropdownOption<T extends string> = {
  value: T;
  label: string;
  /** Ícono a la izquierda (un logo, un estado…). */
  icon?: ReactNode;
};

type DropdownProps<T extends string> = {
  label: string;
  options: readonly DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Lo que se ve en el botón (por defecto: ícono y nombre de lo elegido). */
  trigger?: (selected: DropdownOption<T> | undefined, open: boolean) => ReactNode;
  /** Clases del botón. */
  className?: string;
  /** Ancho mínimo de la lista, en px. */
  listWidth?: number;
};

/**
 * Lista desplegable con el estilo de Lenz (la nativa del sistema no se puede pintar), para usar
 * en cualquier lado: la lista se abre por encima de todo (portal), junto al botón. Teclado:
 * flechas para moverse, Enter o Espacio para elegir, Esc para cerrar.
 */
export function Dropdown<T extends string>({
  label,
  options,
  value,
  onChange,
  trigger,
  className = "",
  listWidth = 180,
}: DropdownProps<T>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options.find((o) => o.value === value);

  // Junto al botón: abajo si cabe, si no arriba; sin salirse por los lados.
  useLayoutEffect(() => {
    if (!open) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const height = Math.min(280, options.length * 34 + 10);
    const up = rect.bottom + height + 8 > window.innerHeight && rect.top > height + 8;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - listWidth - 8);
    setPlace({ left, top: up ? rect.top - 6 : rect.bottom + 6, up });
  }, [open, options.length, listWidth]);

  // Al abrir, el foco pasa a la lista. Un clic fuera, desplazar o cambiar el tamaño la cierran.
  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!listRef.current?.contains(target) && !buttonRef.current?.contains(target))
        setOpen(false);
    };
    const onAway = (e: Event) => {
      if (!listRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onAway, true);
    window.addEventListener("resize", onAway);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onAway, true);
      window.removeEventListener("resize", onAway);
    };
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
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
        className={className}
      >
        {trigger ? (
          trigger(selected, open)
        ) : (
          <>
            {selected?.icon}
            <span className="min-w-0 truncate">{selected?.label}</span>
            <DropdownChevron open={open} />
          </>
        )}
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            tabIndex={-1}
            aria-label={label}
            aria-activedescendant={`${id}-${active}`}
            onKeyDown={onListKey}
            style={{
              left: place.left,
              top: place.top,
              minWidth: listWidth,
              transformOrigin: place.up ? "bottom left" : "top left",
              translate: place.up ? "0 -100%" : undefined,
            }}
            className="fixed z-[1100] flex max-h-[280px] flex-col gap-0.5 overflow-y-auto rounded-xl border border-electric-400/30 bg-navy-900 p-1 shadow-pop outline-none transition-[opacity,scale] duration-150 ease-out starting:scale-[0.97] starting:opacity-0 motion-reduce:transition-none"
          >
            {options.map((o, i) => {
              const isSelected = o.value === value;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado lo maneja la lista con aria-activedescendant
                <div
                  key={o.value || "__none"}
                  id={`${id}-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-small ${i === active ? "bg-electric-400/12 text-ice" : "text-ice/75"}`}
                >
                  {o.icon && (
                    <span className="grid w-4 flex-none place-items-center">{o.icon}</span>
                  )}
                  <span className={`min-w-0 flex-1 truncate ${isSelected ? "font-medium" : ""}`}>
                    {o.label}
                  </span>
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
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

export function DropdownChevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`size-3 flex-none opacity-60 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
