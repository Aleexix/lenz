import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, type WheelEvent } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { hasMod, isMac } from "@/lib/platform";
import { EDITOR_FONT, type MarkdownView } from "@/settings/persistence";
import { isDirty, type OpenFile, useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { useSettingsStore } from "@/stores/settings-store";
import { languageFor, lenzEditorExtensions, wrapCompartment, wrapExtension } from "./editor-setup";
import { ImagePreview, MarkdownPreview } from "./PreviewPanes";
import { extension, relativePath } from "./paths";
import { previewKind } from "./preview";

/** Cada cuánto se mira si el archivo abierto cambió en disco (p. ej. lo editó un agente). */
const DISK_CHECK_MS = 2000;

const MD_MODES: MarkdownView[] = ["code", "split", "preview"];

type FileEditorProps = {
  /** Escribe `@ruta` en la terminal activa (sin enviarlo). */
  onMention: (relative: string) => void;
  /** Nombre de la terminal que recibiría la mención (para mostrarlo), o `null` si no hay. */
  sessionTitle: string | null;
};

/** Pestañas de archivos abiertos y el editor (CodeMirror 6) del activo. */
export function FileEditor({ onMention, sessionTitle }: FileEditorProps) {
  const t = useT().explorer;
  const files = useExplorerStore((s) => s.files);
  const activePath = useExplorerStore((s) => s.activePath);
  const root = useExplorerRoot();
  const setActive = useExplorerStore((s) => s.setActive);
  const closeFile = useExplorerStore((s) => s.closeFile);
  const checkDisk = useExplorerStore((s) => s.checkDisk);
  const resolveConflict = useExplorerStore((s) => s.resolveConflict);
  const zoom = useExplorerStore((s) => s.zoom);
  const toggleWrap = useExplorerStore((s) => s.toggleWrap);
  const toggleSvgCode = useExplorerStore((s) => s.toggleSvgCode);
  const openFile = useExplorerStore((s) => s.openFile);
  const fontSize = useSettingsStore((s) => s.settings.editorFontSize);
  const wrap = useSettingsStore((s) => s.settings.editorWrap);
  const mdMode = useSettingsStore((s) => s.settings.markdownView);
  const update = useSettingsStore((s) => s.update);
  const active = files.find((f) => f.path === activePath) ?? null;
  const setMdMode = (markdownView: MarkdownView) => update({ markdownView });

  // Recargar si un agente cambia el archivo.
  useEffect(() => {
    if (!activePath) return;
    const id = window.setInterval(() => void checkDisk(activePath), DISK_CHECK_MS);
    return () => window.clearInterval(id);
  }, [activePath, checkDisk]);

  if (!active) return null;
  const relative = root ? relativePath(root, active.path) : active.name;
  const mod = isMac ? "⌘" : "Ctrl ";
  const toggleKeys = isMac ? "⌘⇧V" : "Ctrl Shift V";
  const kind = previewKind(active.path);
  const isSvg = extension(active.path) === "svg";
  // Qué se muestra: el código, la vista previa o ambos. Un SVG se ve como imagen por defecto.
  const showImage = kind === "image" && (!isSvg || !active.svgAsCode || active.text === null);
  const mode: MarkdownView = kind === "markdown" && active.text !== null ? mdMode : "code";
  const showCode = !showImage && mode !== "preview";
  const showMd = kind === "markdown" && active.text !== null && mode !== "code";

  // Mod+Shift+V (como en VS Code): alterna entre el código y la vista previa.
  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (!hasMod(e) || !e.shiftKey || e.code !== "KeyV") return;
    if (kind === "markdown") setMdMode(mdMode === "preview" ? "code" : "preview");
    else if (isSvg) toggleSvgCode(active.path);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <section
      aria-label={t.editor}
      className="flex h-full min-w-0 flex-col"
      onKeyDownCapture={onKeyDownCapture}
    >
      <div
        role="tablist"
        aria-label={t.openFiles}
        className="flex h-8 flex-none items-end gap-0.5 overflow-x-auto border-navy-800 border-b px-1 [scrollbar-width:none]"
      >
        {files.map((f) => (
          <FileTab
            key={f.path}
            file={f}
            selected={f.path === activePath}
            onSelect={() => setActive(f.path)}
            onClose={() => closeFile(f.path)}
          />
        ))}
      </div>

      <div className="flex h-7 flex-none items-center gap-1.5 border-navy-800 border-b px-2.5 font-mono text-[11px] text-ice/50">
        <span className="min-w-0 flex-1 truncate" title={active.path}>
          {relative}
        </span>
        {kind === "markdown" && active.text !== null && (
          <fieldset className="m-0 mr-1 flex flex-none items-center rounded-md border border-navy-800 p-px">
            <legend className="sr-only">{t.mdView(toggleKeys)}</legend>
            {MD_MODES.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={mdMode === id}
                title={`${t.mdModes[id].title} (${t.toggles(toggleKeys)})`}
                onClick={() => setMdMode(id)}
                className={`cursor-pointer rounded border-0 px-1.5 py-px text-[10.5px] ${
                  mdMode === id
                    ? "bg-electric-600/30 text-ice"
                    : "bg-transparent text-inherit hover:text-ice"
                }`}
              >
                {t.mdModes[id].label}
              </button>
            ))}
          </fieldset>
        )}
        {isSvg && active.text !== null && (
          <ToolButton
            label={`${active.svgAsCode ? t.svgAsImage : t.svgAsCode} (${toggleKeys})`}
            onClick={() => toggleSvgCode(active.path)}
            pressed={active.svgAsCode}
          >
            {"</>"}
          </ToolButton>
        )}
        {!showImage && (
          <>
            <ToolButton
              label={`${t.zoomOut} (${mod}−)`}
              onClick={() => zoom(-1)}
              disabled={fontSize <= EDITOR_FONT.min}
            >
              A−
            </ToolButton>
            <button
              type="button"
              title={`${t.fontSize(EDITOR_FONT.normal)} (${mod}0)`}
              onClick={() => zoom(0)}
              className="w-7 cursor-pointer rounded border-0 bg-transparent text-center text-inherit tabular-nums hover:bg-navy-800 hover:text-ice"
            >
              {fontSize}
            </button>
            <ToolButton
              label={`${t.zoomIn} (${mod}+)`}
              onClick={() => zoom(1)}
              disabled={fontSize >= EDITOR_FONT.max}
            >
              A+
            </ToolButton>
            <ToolButton label={t.wrap(wrap)} onClick={toggleWrap} pressed={wrap}>
              ↵
            </ToolButton>
          </>
        )}
        <button
          type="button"
          disabled={!sessionTitle}
          onClick={() => onMention(relative)}
          title={sessionTitle ? t.mentionHint(relative, sessionTitle) : t.mentionNoSession}
          className="ml-1 flex flex-none cursor-pointer items-center gap-1 rounded-md border border-electric-400/30 bg-electric-600/10 px-2 py-0.5 text-electric-400 transition-colors hover:border-electric-400 hover:bg-electric-600/25 disabled:cursor-default disabled:opacity-40 motion-reduce:transition-none"
        >
          {t.mention}
        </button>
      </div>

      {active.conflict && (
        <div
          role="alert"
          className="flex flex-none flex-wrap items-center gap-2 border-amber-400/30 border-b bg-amber-400/10 px-3 py-1.5 text-amber-100 text-xs"
        >
          <span className="flex-1">{t.conflict}</span>
          <Button variant="ghost" onClick={() => void resolveConflict(active.path, true)}>
            {t.useDisk}
          </Button>
          <Button onClick={() => void resolveConflict(active.path, false)}>{t.keepMine}</Button>
        </div>
      )}
      {active.saveError && !active.conflict && (
        <p
          role="alert"
          className="m-0 flex-none border-err/30 border-b bg-err/10 px-3 py-1.5 text-err text-xs"
        >
          {t.saveFailed(active.saveError)}
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        {showImage ? (
          <div className="min-w-0 flex-1">
            {/* `key`: otra imagen empieza de cero (sin el tamaño ni el zoom de la anterior). */}
            <ImagePreview key={active.path} path={active.path} modified={active.modified} />
          </div>
        ) : active.text === null ? (
          <div className="flex h-full flex-1 items-center justify-center p-6 text-center text-ice/50 text-sm">
            {t.cantOpen(active.reason)}
          </div>
        ) : (
          <>
            {/* El editor se oculta (no se desmonta) para no perder deshacer ni el cursor. */}
            <div className={`relative min-w-0 flex-1 ${showCode ? "" : "hidden"}`}>
              <CodeView file={active} fontSize={fontSize} wrap={wrap} />
            </div>
            {showMd && (
              <div
                className={`min-w-0 flex-1 bg-navy-950/60 ${showCode ? "border-navy-800 border-l" : ""}`}
              >
                <MarkdownPreview
                  text={active.text}
                  path={active.path}
                  root={root}
                  onOpen={(p) => void openFile(p)}
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function ToolButton({
  label,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-5 min-w-6 cursor-pointer items-center justify-center rounded border-0 px-1 hover:bg-navy-800 hover:text-ice disabled:cursor-default disabled:opacity-30 ${
        pressed ? "bg-electric-600/25 text-ice" : "bg-transparent text-inherit"
      }`}
    >
      {children}
    </button>
  );
}

function FileTab({
  file,
  selected,
  onSelect,
  onClose,
}: {
  file: OpenFile;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const t = useT().explorer;
  const dirty = isDirty(file);
  return (
    <div
      className={`group flex h-7 max-w-48 flex-none items-center rounded-t-md border border-b-0 font-mono text-[11.5px] ${
        selected
          ? "border-navy-800 bg-navy-900/80 text-ice"
          : "border-transparent text-ice/50 hover:text-ice"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        title={file.path}
        onClick={onSelect}
        className="h-full min-w-0 cursor-pointer truncate border-0 bg-transparent pr-1 pl-2.5 text-inherit"
      >
        {file.name}
      </button>
      <button
        type="button"
        aria-label={dirty ? t.closeDirty(file.name) : t.close(file.name)}
        title={dirty ? t.closeDirtyHint : t.closeHint}
        onClick={onClose}
        className="flex size-5 flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/40 hover:text-ice"
      >
        {dirty ? <span className="size-2 rounded-full bg-amber-400 group-hover:hidden" /> : null}
        <span className={dirty ? "hidden group-hover:inline" : ""}>×</span>
      </button>
    </div>
  );
}

/** El lenguaje del archivo se carga a demanda y se aplica sin recrear el estado (así no se
 * pierde el historial de deshacer). */
const language = new Compartment();

/**
 * El editor CodeMirror. Se guarda un `EditorState` por archivo (historial de deshacer, cursor y
 * desplazamiento) para que cambiar de pestaña no los pierda.
 */
function CodeView({ file, fontSize, wrap }: { file: OpenFile; fontSize: number; wrap: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const pathRef = useRef(file.path);
  const wrapRef = useRef(wrap);
  wrapRef.current = wrap;
  const editText = useExplorerStore((s) => s.editText);
  const save = useExplorerStore((s) => s.save);
  const zoom = useExplorerStore((s) => s.zoom);
  const toggleWrap = useExplorerStore((s) => s.toggleWrap);

  // Una sola vista; al cambiar de archivo se le pone el estado de ese archivo.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({ parent: host });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al cambiar de archivo; lo que escribe el usuario ya está en la vista.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || file.text === null) return;
    const previous = pathRef.current;
    if (previous !== file.path && states.current.has(previous)) {
      states.current.set(previous, view.state);
    }
    pathRef.current = file.path;
    const known = states.current.get(file.path);
    const state =
      known ??
      EditorState.create({
        doc: file.text,
        extensions: [
          basicSetup,
          language.of([]),
          lenzEditorExtensions(
            {
              onSave: () => void save(pathRef.current),
              onZoom: zoom,
              onToggleWrap: toggleWrap,
            },
            wrapRef.current,
          ),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) editText(pathRef.current, update.state.doc.toString());
          }),
        ],
      });
    states.current.set(file.path, state);
    view.setState(state);
    view.dispatch({ effects: wrapCompartment.reconfigure(wrapExtension(wrapRef.current)) });
    view.focus();

    if (known) return;
    let cancelled = false;
    void languageFor(file.name).then((ext) => {
      if (cancelled || !ext || pathRef.current !== file.path) return;
      viewRef.current?.dispatch({ effects: language.reconfigure(ext) });
    });
    return () => {
      cancelled = true;
    };
  }, [file.path]);

  // Ajuste de línea (Alt+Z o el botón ↵).
  useEffect(() => {
    viewRef.current?.dispatch({ effects: wrapCompartment.reconfigure(wrapExtension(wrap)) });
  }, [wrap]);

  // Si el texto cambió desde afuera (se recargó del disco), se reemplaza el documento.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || file.text === null || pathRef.current !== file.path) return;
    const current = view.state.doc.toString();
    if (current !== file.text) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: file.text } });
    }
  }, [file.text, file.path]);

  // Mod+rueda del mouse: zoom, como en VS Code.
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!hasMod(e)) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1 : -1);
  };

  return (
    <div
      className="absolute inset-0"
      style={{ "--lenz-editor-font": `${fontSize}px` } as CSSProperties}
      onWheel={onWheel}
    >
      <div ref={hostRef} className="h-full w-full" />
    </div>
  );
}
