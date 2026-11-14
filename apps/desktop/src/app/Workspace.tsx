import type { ReactNode } from "react";
import { useEffect } from "react";
import mark from "@/assets/brand/lenz-mark-white.svg";
import { Canvas } from "@/canvas/Canvas";
import { CanvasIcon, TerminalIcon } from "@/components/ui/icons";
import { hasBackend } from "@/lib/ipc";
import { hasMod, isMac, modLabel } from "@/lib/platform";
import { useSessionsStore } from "@/stores/sessions-store";
import { useWorkspaceStore, type WorkspaceView } from "@/stores/workspace-store";
import { TerminalScreen } from "@/terminal/TerminalScreen";

const VIEWS: { id: WorkspaceView; label: string; key: string; icon: ReactNode }[] = [
  { id: "terminal", label: "Terminal", key: "1", icon: <TerminalIcon className="size-5" /> },
  { id: "canvas", label: "Lienzo", key: "2", icon: <CanvasIcon className="size-5" /> },
];

/** Pantalla de trabajo: barra lateral con las vistas (Terminal, Lienzo) y la vista elegida. */
export function Workspace() {
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);
  const running = useSessionsStore((s) => s.sessions.filter((x) => !x.exited).length);

  // Mod+1 / Mod+2 cambian de vista.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hasMod(e)) return;
      const target = VIEWS.find((v) => v.key === e.key);
      if (!target) return;
      e.preventDefault();
      setView(target.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setView]);

  return (
    <div className="flex h-full flex-col bg-navy-950">
      {/* Barra superior: se arrastra la ventana desde aquí. En Windows deja sitio a los controles. */}
      <header
        data-tauri-drag-region
        className={`flex h-11 flex-none select-none items-center gap-3 border-electric-400/15 border-b bg-navy-975 ${isMac ? "pl-20" : "pl-4"} ${hasBackend() && !isMac ? "pr-36" : "pr-4"}`}
      >
        <span data-tauri-drag-region className="font-semibold text-[17px] tracking-[-0.035em]">
          Lenz
        </span>
        <span data-tauri-drag-region className="font-mono text-[12px] text-ice/45">
          {view === "terminal" ? "terminal" : "lienzo"}
        </span>
        <span
          data-tauri-drag-region
          className="ml-auto rounded-md border border-electric-400/30 bg-electric-400/10 px-2 py-0.5 font-mono text-[11px] text-electric-400"
        >
          {running} corriendo
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Vistas"
          className="flex w-[68px] flex-none flex-col items-center gap-1.5 border-electric-400/15 border-r bg-navy-975 py-3"
        >
          <img src={mark} alt="" className="mb-2 w-8 opacity-90" />
          {VIEWS.map((v) => {
            const on = v.id === view;
            return (
              <button
                key={v.id}
                type="button"
                aria-current={on ? "page" : undefined}
                title={`${v.label} (${modLabel(v.key)})`}
                className={`flex w-14 cursor-pointer flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[10.5px] transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${on ? "border-electric-400/60 bg-electric-600 text-white shadow-[0_0_0_3px_rgba(47,107,240,0.25)]" : "border-transparent bg-transparent text-ice/55 hover:bg-navy-900 hover:text-ice"}`}
                onClick={() => setView(v.id)}
              >
                {v.icon}
                {v.label}
              </button>
            );
          })}
        </nav>

        <main className="relative min-w-0 flex-1">
          {view === "terminal" ? <TerminalScreen /> : <Canvas />}
        </main>
      </div>
    </div>
  );
}
