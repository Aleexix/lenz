import { lazy, Suspense } from "react";

/** El editor (CodeMirror) va en su propio chunk: solo se descarga al abrir el primer archivo. */
const load = () => import("./FileEditorView");
const FileEditorView = lazy(() => load().then((m) => ({ default: m.FileEditorView })));

/** Descarga el editor por adelantado (en un momento libre), para que abrir un archivo sea inmediato. */
export const preloadFileEditor = () => void load();

export function FileEditor() {
  return (
    <Suspense fallback={<div className="h-full bg-navy-950" />}>
      <FileEditorView />
    </Suspense>
  );
}
