import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { modLabel } from "@/lib/platform";
import { useShortcutLabel } from "@/lib/use-shortcuts";
import { useMascotStore } from "@/stores/mascot-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Hammerhead } from "./Hammerhead";
import { type MascotAgent, type MascotTexts, mascotMood, SLEEP_AFTER_MS } from "./mascot-mood";

type MascotProps = {
  agents: MascotAgent[];
  /** Ir a una sesión (clic cuando alguien espera o algo terminó). */
  onGoTo: (sessionId: string) => void;
  onNewTerminal: () => void;
};

/** Cada cuánto se recalcula (reloj del "trabajando… 2 min" y del sueño). */
const TICK_MS = 5000;

/**
 * La mascota de Lenz: flota en una esquina de la vista Terminal y reacciona a lo que pasa.
 * Nada tranquila, se alarma si una terminal te necesita, celebra cuando un proceso termina y se
 * duerme si no hay nadie. Clic: va a la sesión que importa o abre un menú corto.
 */
export function Mascot({ agents, onGoTo, onNewTerminal }: MascotProps) {
  const t = useT().mascot;
  const corner = useSettingsStore((s) => s.settings.mascotCorner);
  const update = useSettingsStore((s) => s.update);
  const reaction = useMascotStore((s) => s.reaction);
  const lastActivity = useMascotStore((s) => s.lastActivity);
  const poke = useMascotStore((s) => s.poke);
  const [now, setNow] = useState(Date.now);
  const [menu, setMenu] = useState(false);
  const [hover, setHover] = useState(false);
  const [spin, setSpin] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const keys = {
    search: useShortcutLabel("terminalSearch"),
    next: useShortcutLabel("terminalNext"),
    settings: useShortcutLabel("openSettings"),
    paste: modLabel("V"),
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // Actividad del usuario: no dormirse. Se avisa como mucho una vez cada 30 s (o al despertar).
  const lastPoke = useRef(0);
  useEffect(() => {
    const onActivity = () => {
      const time = Date.now();
      const sleeping = time - useMascotStore.getState().lastActivity > SLEEP_AFTER_MS;
      if (sleeping || time - lastPoke.current > 30_000) {
        lastPoke.current = time;
        poke();
        if (sleeping) setNow(time);
      }
    };
    window.addEventListener("keydown", onActivity, true);
    window.addEventListener("pointermove", onActivity, { passive: true });
    return () => {
      window.removeEventListener("keydown", onActivity, true);
      window.removeEventListener("pointermove", onActivity);
    };
  }, [poke]);

  // Una reacción nueva recalcula enseguida (sin esperar al reloj).
  useEffect(() => {
    if (reaction) setNow(Date.now());
  }, [reaction]);

  // Cerrar el menú con Esc o con un clic afuera.
  useEffect(() => {
    if (!menu) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // Barato de calcular: se hace en cada render.
  const texts: MascotTexts = { ...t, tips: t.tips(keys) };
  const view = mascotMood(agents, reaction, now, lastActivity, texts);
  // El globo aparece solo cuando hay algo que decir; el resto, al pasar el mouse.
  const bubble = !menu && (hover || view.mood === "waiting" || view.mood === "celebrate");
  const left = corner === "left";

  const onClick = () => {
    if (view.target) {
      onGoTo(view.target);
      return;
    }
    setSpin((n) => n + 1);
    setMenu((v) => !v);
  };

  const item =
    "block w-full cursor-pointer rounded-md border-0 bg-transparent px-2.5 py-1.5 text-left text-[12px] text-ice/80 hover:bg-navy-800 hover:text-ice";

  return (
    <div
      ref={rootRef}
      className={`pointer-events-none absolute bottom-3 z-20 flex flex-col ${
        left ? "left-4 items-start" : "right-4 items-end"
      }`}
    >
      {bubble && (
        <output
          aria-live="polite"
          className={`lenz-toast mb-1.5 max-w-64 rounded-xl border px-3 py-2 text-[12px] leading-snug shadow-black/40 shadow-lg backdrop-blur ${
            view.mood === "waiting"
              ? "border-amber-400/50 bg-navy-900/95 text-amber-100"
              : view.mood === "celebrate"
                ? "border-emerald-400/40 bg-navy-900/95 text-emerald-100"
                : "border-electric-400/30 bg-navy-900/90 text-ice/85"
          }`}
        >
          {view.message}
        </output>
      )}
      {menu && (
        <div
          role="menu"
          className="lenz-toast pointer-events-auto mb-1.5 w-52 rounded-xl border border-electric-400/30 bg-navy-900/97 p-1 shadow-black/50 shadow-xl"
        >
          <p className="m-0 px-2.5 pt-1.5 pb-1 text-[11px] text-ice/45">{t.hello}</p>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setMenu(false);
              onNewTerminal();
            }}
          >
            + {t.newTerminal}
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => update({ mascotCorner: left ? "right" : "left" })}
          >
            ⇆ {t.switchCorner}
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => update({ mascot: false })}
          >
            {t.hide} <span className="text-ice/40">{t.hideHint}</span>
          </button>
        </div>
      )}
      <button
        type="button"
        aria-label={t.label(view.message)}
        onClick={onClick}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        className="pointer-events-auto relative cursor-pointer rounded-2xl border-0 bg-transparent p-1 opacity-85 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-electric-400 motion-reduce:transition-none"
      >
        <span key={spin} className={spin ? "lenz-m-spin block" : "block"}>
          <Hammerhead mood={view.mood} size={58} />
        </span>
        {view.working > 0 && (
          <span className="absolute -top-0.5 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-electric-600 px-1 font-mono text-[9.5px] text-white shadow">
            {view.working}
          </span>
        )}
      </button>
    </div>
  );
}
