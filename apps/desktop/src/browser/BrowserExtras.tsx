import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon } from "@/components/ui/icons";
import { SharkSpinner } from "@/components/ui/SharkSpinner";
import { type Messages, useT } from "@/i18n/i18n";
import type { BrowserSession, BrowserStep } from "./browser-session";
import { displayUrl } from "./cdp";

/** Lo que va a hacer el agente, en palabras: "va a hacer clic en «Agregar al carrito»". */
export function stepLabel(m: Messages["canvas"]["browser"], step: BrowserStep): string {
  const target = step.target ?? "";
  const text = step.text ?? "";
  const a = m.actions;
  switch (step.tool) {
    case "browser_click":
      return a.click(target);
    case "browser_type":
      return a.type(text, target);
    case "browser_navigate":
      return a.navigate(displayUrl(text) || text);
    case "browser_navigate_back":
      return a.back;
    case "browser_hover":
      return a.hover(target);
    case "browser_select_option":
      return a.select(text, target);
    case "browser_press_key":
      return a.key(text);
    case "browser_fill_form":
      return a.fill;
    case "browser_snapshot":
      return a.read;
    case "browser_take_screenshot":
      return a.screenshot;
    case "browser_console_messages":
      return a.console;
    case "browser_network_requests":
    case "browser_network_request":
      return a.network;
    case "browser_tabs":
      return a.tabs;
    case "browser_wait_for":
      return a.wait;
    case "browser_evaluate":
    case "browser_run_code_unsafe":
      return a.code;
    default:
      return a.other(step.tool.replace(/^browser_/, "").replace(/_/g, " "));
  }
}

/** Tamaño de un elemento (px de diseño), al día cuando cambia. */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/**
 * La barra de abajo del navegador, a la derecha: lo que Claude está por hacer ("va a hacer clic
 * en «…»") mientras pasa, y si no, quién lo maneja. No tapa la página.
 */
export function ActivityStatus({ session }: { session: BrowserSession }) {
  const t = useT();
  const m = t.canvas.browser;
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  if (snap.current && !snap.control) {
    return (
      <span className="lenz-browser-chip ml-auto flex min-w-0 items-center gap-1.5 pr-1.5 text-electric-400">
        <SharkSpinner size={14} className="flex-none" />
        <span className="truncate">
          <span className="font-medium">Claude</span>{" "}
          <span className="text-ice/80">{stepLabel(m, snap.current)}</span>
        </span>
      </span>
    );
  }
  return (
    <span className="ml-auto truncate pr-1.5 text-ice/60">
      {snap.control ? m.controlHint : m.watching}
    </span>
  );
}

/**
 * El cursor del agente sobre la página: va a donde se mueve el mouse de Claude y, al hacer clic,
 * late y resalta el elemento. Se esconde al quedarse quieto o cuando el usuario tiene el control.
 */
export function AgentCursor({
  session,
  area,
}: {
  session: BrowserSession;
  area: RefObject<HTMLDivElement | null>;
}) {
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  const { w, h } = useSize(area);
  const [now, setNow] = useState(Date.now);
  // Para que el cursor se apague solo un rato después del último movimiento.
  useEffect(() => {
    if (!snap.pointer) return;
    const timer = setTimeout(() => setNow(Date.now()), 3200);
    return () => clearTimeout(timer);
  }, [snap.pointer]);
  const p = snap.pointer;
  const page = snap.page;
  if (!p || !page || snap.control || w === 0 || now - p.at > 3000) return null;
  const scale = Math.min(w / page.width, h / page.height);
  const left = (w - page.width * scale) / 2;
  const x = left + p.x * scale;
  const y = p.y * scale;
  const fresh = p.click && Date.now() - p.click.at < 900;
  const rect = fresh ? p.click?.rect : null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {rect && (
        <div
          className="lenz-browser-target absolute rounded-md border-2 border-electric-400 bg-electric-400/10"
          style={{
            left: left + rect.x * scale - 3,
            top: rect.y * scale - 3,
            width: rect.w * scale + 6,
            height: rect.h * scale + 6,
          }}
        />
      )}
      <div
        className="absolute transition-transform duration-150 ease-out motion-reduce:transition-none"
        style={{ transform: `translate(${x}px, ${y}px)`, left: 0, top: 0 }}
      >
        {fresh && (
          <span
            key={p.click?.at}
            className="lenz-browser-ripple absolute -top-4 -left-4 size-8 rounded-full border-2 border-electric-400"
          />
        )}
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="drop-shadow">
          <path
            d="M5 3l14 10-6.5 1L9 21z"
            fill="var(--color-electric-400)"
            stroke="#fff"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
        <span className="absolute top-4 left-4 rounded bg-electric-400 px-1.5 py-px font-medium text-micro text-navy-975">
          Claude
        </span>
      </div>
    </div>
  );
}

/** La bitácora: cada paso del agente con cómo quedó la página. Clic en uno para verlo grande. */
export function StepsStrip({
  session,
  onPick,
}: {
  session: BrowserSession;
  onPick: (step: BrowserStep) => void;
}) {
  const t = useT();
  const m = t.canvas.browser;
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  if (snap.steps.length === 0) {
    return <div className="px-3 py-4 text-center text-caption text-ice/45">{m.noSteps}</div>;
  }
  return (
    <div className="nowheel flex gap-2 overflow-x-auto p-2">
      {[...snap.steps].reverse().map((s, i) => (
        <button
          key={s.key}
          type="button"
          onClick={() => onPick(s)}
          className="flex w-[148px] flex-none cursor-pointer flex-col gap-1 rounded-lg border border-navy-800 bg-navy-900 p-1.5 text-left hover:border-ice/20"
        >
          <span className="relative block h-[78px] overflow-hidden rounded bg-navy-975">
            {s.thumb ? (
              <img src={s.thumb} alt="" className="size-full object-cover object-top" />
            ) : (
              <span className="grid size-full place-items-center">
                <SharkSpinner size={18} className="text-electric-400" />
              </span>
            )}
            <span className="absolute top-1 left-1 rounded bg-navy-975/85 px-1 font-mono text-micro text-ice/70 tabular-nums">
              {snap.steps.length - i}
            </span>
          </span>
          <span className="line-clamp-2 text-caption text-ice/75 leading-snug">
            {stepLabel(m, s)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Un paso de la bitácora en grande (la página como estaba). */
export function StepPreview({ step, onClose }: { step: BrowserStep; onClose: () => void }) {
  const t = useT();
  const m = t.canvas.browser;
  return (
    <div className="nodrag absolute inset-0 z-[2] flex flex-col bg-navy-975">
      <div className="flex items-center gap-2 border-navy-800 border-b px-3 py-1.5 text-small">
        <span className="truncate text-ice">
          <span className="font-medium">Claude</span> {stepLabel(m, step)}
        </span>
        <span className="truncate font-mono text-caption text-ice/45">{displayUrl(step.url)}</span>
        <button
          type="button"
          className="ml-auto h-6 flex-none cursor-pointer rounded-md border border-navy-800 bg-transparent px-2 text-caption text-ice hover:bg-navy-800"
          onClick={onClose}
        >
          {m.backToLive}
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center p-2">
        {step.thumb ? (
          <img src={step.thumb} alt="" className="max-h-full max-w-full rounded object-contain" />
        ) : (
          <span className="text-caption text-ice/45">{m.noThumb}</span>
        )}
      </div>
    </div>
  );
}

/** Consola y red de la página: errores, avisos y pedidos que fallaron. Claude también los lee. */
export function ConsolePanel({ session }: { session: BrowserSession }) {
  const t = useT();
  const m = t.canvas.browser;
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  const [only, setOnly] = useState<"all" | "errors">("all");
  const logs = snap.logs.filter((l) => only === "all" || l.level === "error");
  const tone = { error: "text-err", warn: "text-warn", info: "text-ice/50" };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-navy-800 border-b px-3 py-1 text-caption">
        {(["all", "errors"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={only === f}
            onClick={() => setOnly(f)}
            className={`cursor-pointer border-0 bg-transparent p-0 ${only === f ? "text-ice" : "text-ice/50 hover:text-ice"}`}
          >
            {f === "all" ? m.logsAll : m.logsErrors}
          </button>
        ))}
        <span className="text-ice/35">{m.logsHint}</span>
        <IconButton label={m.clearLogs} className="ml-auto" onClick={() => session.clearLogs()}>
          <CloseIcon className="size-3" />
        </IconButton>
      </div>
      <div className="nowheel min-h-0 flex-1 overflow-y-auto font-mono text-caption">
        {logs.length === 0 ? (
          <div className="px-3 py-4 text-center text-ice/45">{m.noLogs}</div>
        ) : (
          [...logs].reverse().map((l) => (
            <div
              key={l.key}
              className="flex gap-2 border-navy-800/60 border-b px-3 py-1 last:border-b-0"
            >
              <span className={`w-12 flex-none ${tone[l.level]}`}>
                {l.source === "network" ? m.network : m.levels[l.level]}
              </span>
              <span className="min-w-0 flex-1 break-all text-ice/80">{l.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** Buscar en la página: Enter la siguiente, Shift+Enter la anterior, Esc cierra. */
export function FindBar({ session, onClose }: { session: BrowserSession; onClose: () => void }) {
  const t = useT();
  const m = t.canvas.browser;
  const [text, setText] = useState("");
  return (
    <div className="nodrag absolute top-2 right-2 z-[3] flex items-center gap-1 rounded-lg border border-navy-800 bg-navy-900 py-1 pr-1 pl-2.5 shadow-pop">
      <input
        // biome-ignore lint/a11y/noAutofocus: se abre para escribir lo que se busca.
        autoFocus
        className="w-48 border-0 bg-transparent p-0 text-ice text-small outline-none placeholder:text-ice/35"
        placeholder={m.findPlaceholder}
        aria-label={m.find}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") session.find(text, e.shiftKey);
          if (e.key === "Escape") onClose();
        }}
      />
      <IconButton label={m.closeFind} onClick={onClose}>
        <CloseIcon className="size-3" />
      </IconButton>
    </div>
  );
}
