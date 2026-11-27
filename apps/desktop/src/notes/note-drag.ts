import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { useNotesStore } from "@/stores/notes-store";
import { isInside, parentOf } from "./note-paths";

/**
 * Arrastrar notas y carpetas del árbol, con eventos de puntero (en Windows, Tauri se queda con
 * el arrastre nativo de HTML para soltar archivos, así que `draggable` no sirve).
 *
 * - Sobre una carpeta (o el fondo del árbol): mueve ahí la nota o carpeta.
 * - Sobre el editor: escribe un `[[enlace]]` a la nota donde se suelta.
 */

/** Píxeles que hay que mover el puntero antes de que un clic se vuelva arrastre. */
const THRESHOLD = 5;
/** Tiempo sobre una carpeta cerrada antes de que se abra sola. */
const EXPAND_MS = 650;

type DragState = {
  /** Lo que se arrastra; `null` si no hay arrastre. */
  path: string | null;
  isDir: boolean;
  x: number;
  y: number;
  /** Carpeta donde caería (`""` es la raíz), o `null` si no se puede soltar ahí. */
  over: string | null;
  /** Está sobre el editor: al soltar se escribe un enlace. */
  overEditor: boolean;
};

export const useNoteDrag = create<DragState>(() => ({
  path: null,
  isDir: false,
  x: 0,
  y: 0,
  over: null,
  overEditor: false,
}));

/** Lo registra el editor de notas: escribe el enlace en ese punto; `false` si no pudo. */
let editorDrop: ((x: number, y: number, path: string) => boolean) | null = null;
export const setEditorDrop = (handler: typeof editorDrop) => {
  editorDrop = handler;
};

/** Hubo arrastre: el clic que viene después no debe abrir la nota. */
let suppressClick = false;
export const consumeDragClick = () => {
  const was = suppressClick;
  suppressClick = false;
  return was;
};

/** Empieza a seguir el puntero desde una fila del árbol (solo con el botón principal). */
export function startNoteDrag(e: ReactPointerEvent, path: string, isDir: boolean) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let dragging = false;
  let expandTimer = 0;
  let expandFor: string | null = null;

  const dropTarget = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    const editor = !isDir && !!el?.closest(".cm-editor");
    const dirEl = el?.closest<HTMLElement>("[data-drop-dir]");
    let over = dirEl ? (dirEl.dataset.dropDir ?? null) : null;
    // No se puede meter una carpeta en sí misma, ni dejar algo donde ya está.
    if (over !== null && (isInside(over, path) || parentOf(path) === over)) over = null;
    return { over, editor };
  };

  const onMove = (ev: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < THRESHOLD) return;
      dragging = true;
      document.body.style.cursor = "grabbing";
    }
    const { over, editor } = dropTarget(ev.clientX, ev.clientY);
    useNoteDrag.setState({ path, isDir, x: ev.clientX, y: ev.clientY, over, overEditor: editor });
    // Una carpeta cerrada se abre si el puntero se queda un momento encima.
    if (over !== expandFor) {
      window.clearTimeout(expandTimer);
      expandFor = over;
      if (over && !useNotesStore.getState().expanded[over]) {
        expandTimer = window.setTimeout(() => {
          useNotesStore.setState((s) => ({ expanded: { ...s.expanded, [over]: true } }));
        }, EXPAND_MS);
      }
    }
  };

  const finish = (ev: PointerEvent, cancelled: boolean) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.clearTimeout(expandTimer);
    document.body.style.cursor = "";
    const { over, overEditor } = useNoteDrag.getState();
    useNoteDrag.setState({ path: null, over: null, overEditor: false });
    if (!dragging) return;
    suppressClick = true;
    // El clic llega justo después del `pointerup`: si no llega (se soltó afuera), se olvida.
    window.setTimeout(() => {
      suppressClick = false;
    }, 0);
    if (cancelled) return;
    if (overEditor && editorDrop) {
      const store = useNotesStore.getState();
      editorDrop(ev.clientX, ev.clientY, store.resolver.shortest(path));
      return;
    }
    if (over !== null) void useNotesStore.getState().move(path, over);
  };
  const onUp = (ev: PointerEvent) => finish(ev, false);
  const onCancel = (ev: PointerEvent) => finish(ev, true);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !dragging) return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(new PointerEvent("pointercancel"), true);
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
}
