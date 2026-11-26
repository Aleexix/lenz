import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n/i18n";
import { middleClickClose } from "@/lib/middle-click-close";
import { hasMod, isMac } from "@/lib/platform";
import { EDITOR_FONT, type MarkdownView } from "@/settings/persistence";
import { isDirty, type OpenFile, useExplorerRoot, useExplorerStore } from "@/stores/explorer-store";
import { useSettingsStore } from "@/stores/settings-store";
import { DiffView } from "./DiffView";
import { languageFor, lenzEditorExtensions, wrapCompartment, wrapExtension } from "./editor-setup";
import { FileIcon, FolderIcon } from "./file-icons";
import { fileChange, GIT_LETTER } from "./git-index";
import { markdownLivePreview } from "./markdown-live";
import { ImagePreview, MarkdownPreview } from "./PreviewPanes";
import { extension, relativePath } from "./paths";
import { previewKind } from "./preview";

/** Cada cuánto se mira si el archivo abierto cambió en disco (p. ej. lo editó un agente). */
const DISK_CHECK_MS = 2000;

const MD_MODES: MarkdownView[] = ["code", "preview"];

/** Pestañas de archivos abiertos y el editor (CodeMirror 6) del activo. */
export function FileEditorView() {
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
  const git = useExplorerStore((s) => s.git);
  /** Código o cambios desde el último commit (solo si el archivo tiene cambios en git). */
  const [view, setView] = useState<"code" | "diff">("code");
  const change = git && active ? fileChange(git, active.path) : null;
  const hasChanges = change === "modified" || change === "added" || change === "untracked";
  const showDiff = view === "diff" && hasChanges && active?.text !== null;

  // Otro archivo vuelve a mostrar su código.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al cambiar de archivo.
  useEffect(() => setView("code"), [activePath]);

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
      {/* Pestañas de archivos, como las de las terminales (estilo Orca). */}
      <div
        role="tablist"
        aria-label={t.openFiles}
        className="flex h-[34px] flex-none items-stretch overflow-x-auto border-navy-800 border-b bg-navy-975 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {files.map((f, i) => (
          <FileTab
            key={f.path}
            file={f}
            last={i === files.length - 1}
            selected={f.path === activePath}
            single={files.length === 1}
            onSelect={() => setActive(f.path)}
            onClose={() => closeFile(f.path)}
          />
        ))}
      </div>

      {/* Ruta del archivo (carpetas › archivo) y las herramientas del tipo de archivo. */}
      <div className="flex h-8 flex-none items-center gap-1.5 border-navy-800 border-b bg-navy-950 pr-2 pl-3 text-small text-ice/60">
        <Breadcrumb relative={relative} title={active.path} />
        {hasChanges && change && active.text !== null && (
          <fieldset className="m-0 mr-1 flex flex-none items-center gap-px rounded-md border border-navy-800 bg-navy-975 p-0.5">
            <legend className="sr-only">{t.views.label}</legend>
            {(["code", "diff"] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => setView(id)}
                className={`flex cursor-pointer items-center gap-1 rounded border-0 px-2 py-0.5 text-caption ${
                  view === id
                    ? "bg-navy-800 text-ice"
                    : "bg-transparent text-inherit hover:text-ice"
                }`}
              >
                {t.views[id]}
                {id === "diff" && (
                  <span aria-hidden className="font-mono font-semibold text-warn">
                    {GIT_LETTER[change]}
                  </span>
                )}
              </button>
            ))}
          </fieldset>
        )}
        {kind === "markdown" && active.text !== null && (
          <fieldset className="m-0 mr-1 flex flex-none items-center gap-px rounded-md border border-navy-800 bg-navy-975 p-0.5">
            <legend className="sr-only">{t.mdView(toggleKeys)}</legend>
            {MD_MODES.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={mdMode === id}
                title={`${t.mdModes[id].title} (${t.toggles(toggleKeys)})`}
                onClick={() => setMdMode(id)}
                className={`cursor-pointer rounded border-0 px-2 py-0.5 text-caption ${
                  mdMode === id
                    ? "bg-navy-800 text-ice"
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
              className="w-7 cursor-pointer rounded border-0 bg-transparent text-center font-mono text-caption text-inherit tabular-nums hover:bg-navy-800 hover:text-ice"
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

      <div className="flex min-h-0 flex-1 bg-navy-950">
        {showImage ? (
          <div className="min-w-0 flex-1">
            {/* `key`: otra imagen empieza de cero (sin el tamaño ni el zoom de la anterior). */}
            <ImagePreview key={active.path} path={active.path} modified={active.modified} />
          </div>
        ) : showDiff && active.text !== null ? (
          <DiffView
            path={active.path}
            text={active.text}
            isNew={change !== "modified"}
            modified={active.modified}
            fontSize={fontSize}
          />
        ) : active.text === null ? (
          <div className="flex h-full flex-1 items-center justify-center p-6 text-center text-ice/60 text-sm">
            {t.cantOpen(active.reason)}
          </div>
        ) : (
          <>
            {/* El editor se oculta (no se desmonta) para no perder deshacer ni el cursor. */}
            <div className={`relative min-w-0 flex-1 ${showCode ? "" : "hidden"}`}>
              <CodeView file={active} fontSize={fontSize} wrap={wrap} />
            </div>
            {showMd && (
              <div className="min-w-0 flex-1 bg-navy-950/60">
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
      className={`flex h-6 min-w-6 cursor-pointer items-center justify-center rounded border-0 px-1 font-mono text-caption hover:bg-navy-800 hover:text-ice disabled:cursor-default disabled:opacity-30 ${
        pressed ? "bg-electric-600/25 text-ice" : "bg-transparent text-inherit"
      }`}
    >
      {children}
    </button>
  );
}

/** Carpetas › archivo, con sus íconos (como la barra de ruta de VS Code y Orca). */
function Breadcrumb({ relative, title }: { relative: string; title: string }) {
  const parts = relative.split("/").filter(Boolean);
  const file = parts.pop() ?? relative;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden" title={title}>
      {parts.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: la ruta no cambia de orden.
        <span key={i} className="flex flex-none items-center gap-1">
          <FolderIcon name={part} open={false} />
          <span className="whitespace-nowrap">{part}</span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ice/60"
          >
            <path d="M3.5 2l3 3-3 3" />
          </svg>
        </span>
      ))}
      <span className="flex min-w-0 items-center gap-1.5 text-ice">
        <FileIcon name={file} />
        <span className="truncate">{file}</span>
      </span>
    </span>
  );
}

function FileTab({
  file,
  last,
  selected,
  single,
  onSelect,
  onClose,
}: {
  file: OpenFile;
  last: boolean;
  selected: boolean;
  /** Con un solo archivo no hace falta la línea de la pestaña activa. */
  single: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const t = useT().explorer;
  const dirty = isDirty(file);
  const middleClose = middleClickClose(onClose);
  return (
    <div
      className={`group relative flex w-[200px] min-w-[120px] max-w-[200px] flex-[0_1_200px] items-center text-body ${
        last ? "" : "border-navy-800 border-r"
      } ${selected ? "bg-navy-900/70 text-ice" : "text-ice/60 hover:bg-ice/[0.03] hover:text-ice"}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        title={file.path}
        onClick={onSelect}
        {...middleClose}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent pr-1 pl-3 text-left text-inherit focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-electric-400"
      >
        <FileIcon name={file.name} />
        <span className="truncate">{file.name}</span>
      </button>
      <button
        type="button"
        aria-label={dirty ? t.closeDirty(file.name) : t.close(file.name)}
        title={dirty ? t.closeDirtyHint : t.closeHint}
        onClick={onClose}
        {...middleClose}
        className={`mr-2 flex size-[18px] flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ice/60 hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 ${
          selected || dirty ? "" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        {dirty ? <span className="size-2 rounded-full bg-warn group-hover:hidden" /> : null}
        <svg
          width="9"
          height="9"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
          className={dirty ? "hidden group-hover:block" : ""}
        >
          <path d="M2 2l6 6M8 2L2 8" />
        </svg>
      </button>
      {selected && !single && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-electric-400"
        />
      )}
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
  /** Archivos cuyo estado ya tiene su lenguaje (resaltado) aplicado. */
  const withLanguage = useRef(new Set<string>());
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
          // Un Markdown se edita con formato, como en Obsidian.
          previewKind(file.path) === "markdown" ? markdownLivePreview() : [],
          EditorView.updateListener.of((update) => {
            if (update.docChanged) editText(pathRef.current, update.state.doc.toString());
          }),
        ],
      });
    states.current.set(file.path, state);
    view.setState(state);
    view.dispatch({ effects: wrapCompartment.reconfigure(wrapExtension(wrapRef.current)) });
    view.focus();

    // Por el estado guardado, no por `known`: en desarrollo React monta dos veces y la primera
    // carga se cancela antes de aplicar el lenguaje.
    if (withLanguage.current.has(file.path)) return;
    let cancelled = false;
    void languageFor(file.name).then((ext) => {
      if (cancelled || !ext || pathRef.current !== file.path) return;
      viewRef.current?.dispatch({ effects: language.reconfigure(ext) });
      withLanguage.current.add(file.path);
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
