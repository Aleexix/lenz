import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { isMac } from "@/lib/platform";
import {
  type Binding,
  type BindingProblem,
  bindingFor,
  bindingFromEvent,
  bindingKeys,
  bindingProblem,
  defaultBinding,
  SHORTCUTS,
  type ShortcutAction,
  type ShortcutScope,
  sameBinding,
} from "@/lib/shortcuts";
import { useSettingsStore } from "@/stores/settings-store";
import { SectionHeader } from "../SettingsControls";

const SCOPES: ShortcutScope[] = ["global", "terminal", "notes", "canvas"];

/** Atajos de teclado: clic en una combinación, se pulsa la nueva y queda guardada. */
export function ShortcutsSection() {
  const t = useT();
  const s = t.settings.shortcuts;
  const custom = useSettingsStore((x) => x.settings.shortcuts);
  const update = useSettingsStore((x) => x.update);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [problem, setProblem] = useState<{ action: ShortcutAction; text: string } | null>(null);

  const names: Record<ShortcutAction, string> = {
    viewTerminal: s.viewTerminal,
    viewCanvas: s.viewCanvas,
    viewNotes: s.viewNotes,
    viewBoard: s.viewBoard,
    openSettings: s.openSettings,
    newTerminal: s.newTerminal,
    newTask: s.newTask,
    group: s.group,
    undo: s.undo,
    redo: s.redo,
    terminalNew: s.terminalNew,
    terminalClose: s.terminalClose,
    terminalNext: s.terminalNext,
    terminalPrevious: s.terminalPrevious,
    terminalExplorer: s.terminalExplorer,
    terminalFind: s.terminalFind,
    notesQuickOpen: s.notesQuickOpen,
    notesNew: s.notesNew,
    notesGraph: s.notesGraph,
    notesTask: s.notesTask,
    notesHighlight: s.notesHighlight,
  };

  const describe = (p: BindingProblem) =>
    p === "needsModifier"
      ? s.needsModifier(isMac ? "⌘" : "Ctrl")
      : p === "reserved"
        ? s.reserved
        : s.taken(names[p.takenBy]);

  const save = (action: ShortcutAction, binding: Binding | null) => {
    const next = { ...custom };
    if (!binding || sameBinding(binding, defaultBinding(action))) delete next[action];
    else next[action] = binding;
    update({ shortcuts: next });
  };

  // Mientras se graba, el teclado es del grabador: ningún otro atajo de la app se dispara.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setRecording(null);
        return;
      }
      const binding = bindingFromEvent(e);
      if (!binding) return; // Solo un modificador: se espera la tecla.
      const issue = bindingProblem(custom, recording, binding);
      if (issue) {
        setProblem({ action: recording, text: describe(issue) });
        return;
      }
      save(recording, binding);
      setProblem(null);
      setRecording(null);
    };
    const onDown = () => setRecording(null);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
    };
  });

  const changedCount = Object.keys(custom).length;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeader title={s.title} description={s.description} />
        <Button
          variant="ghost"
          className="mb-3"
          disabled={changedCount === 0}
          onClick={() => {
            update({ shortcuts: {} });
            setProblem(null);
          }}
        >
          {s.resetAll}
        </Button>
      </div>

      {SCOPES.map((scope) => (
        <div key={scope} className="mt-2">
          <h3 className="m-0 mt-3 mb-1 font-medium text-caption text-ice/60 uppercase tracking-[0.08em]">
            {s.scopes[scope]}
          </h3>
          {SHORTCUTS.filter((x) => x.scope === scope).map(({ action }) => {
            const binding = bindingFor(custom, action);
            const isRecording = recording === action;
            const changed = action in custom;
            return (
              <div
                key={action}
                className="flex min-h-[46px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-electric-400/10 border-b py-[7px] last:border-b-0"
              >
                <span className="text-body">{names[action]}</span>
                <span className="flex items-center gap-2">
                  {changed && !isRecording && (
                    <button
                      type="button"
                      aria-label={s.resetLabel(names[action])}
                      title={s.resetLabel(names[action])}
                      onClick={() => save(action, null)}
                      className="cursor-pointer bg-transparent font-mono text-caption text-electric-400 hover:text-ice"
                    >
                      {s.reset}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={s.change(names[action])}
                    aria-pressed={isRecording}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      setProblem(null);
                      setRecording(isRecording ? null : action);
                    }}
                    className={`flex min-h-[30px] cursor-pointer items-center gap-1 rounded-lg border px-1.5 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-electric-400 ${isRecording ? "border-electric-400 bg-electric-400/10" : "border-transparent bg-transparent hover:border-electric-400/30 hover:bg-navy-900"}`}
                  >
                    {isRecording ? (
                      <span className="px-1 font-mono text-caption text-electric-400">
                        {s.recording}
                      </span>
                    ) : (
                      bindingKeys(binding).map((k) => (
                        <kbd
                          key={k}
                          className={`min-w-[22px] rounded-md border border-b-2 bg-navy-900 px-[7px] py-[3px] text-center font-mono text-caption ${changed ? "border-electric-400/60 text-electric-400" : "border-electric-400/30"}`}
                        >
                          {k}
                        </kbd>
                      ))
                    )}
                  </button>
                </span>
                {problem?.action === action && (
                  <span role="alert" className="w-full text-right text-small text-err">
                    {problem.text}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
