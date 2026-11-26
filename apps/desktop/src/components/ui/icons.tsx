import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  ChartColumn,
  FolderTree,
  Group,
  Maximize2,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Settings,
  SquareCheckBig,
  SquareTerminal,
  StickyNote,
  Timer,
  Undo2,
  Workflow,
  X,
} from "lucide-react";

/**
 * Íconos de la interfaz: Lucide (https://lucide.dev, ISC), con el mismo trazo en toda la app.
 * Se exportan con nombre propio para que los componentes no dependan de la librería.
 */
type IconProps = {
  className?: string;
};

const wrap = (Icon: LucideIcon, filled = false) =>
  function LenzIcon({ className }: IconProps) {
    return (
      <Icon
        aria-hidden="true"
        strokeWidth={2}
        className={className}
        fill={filled ? "currentColor" : "none"}
      />
    );
  };

/** Árbol de carpetas (el explorador de archivos). */
export const FilesIcon = wrap(FolderTree);
/** Ventana de terminal con prompt. */
export const TerminalIcon = wrap(SquareTerminal);
/** Nodos conectados (el lienzo). */
export const CanvasIcon = wrap(Workflow);
/** Flecha hacia la derecha. */
export const ArrowRightIcon = wrap(ArrowRight);
/** Tarea: casilla marcada. */
export const TaskIcon = wrap(SquareCheckBig);
/** Nota adhesiva. */
export const NoteIcon = wrap(StickyNote);
/** Agrupar en un squad. */
export const GroupIcon = wrap(Group);
/** Más. */
export const PlusIcon = wrap(Plus);
/** Cerrar (equis). */
export const CloseIcon = wrap(X);
/** Abrir en grande. */
export const ExpandIcon = wrap(Maximize2);
/** Lupa. */
export const SearchIcon = wrap(Search);
/** Deshacer. */
export const UndoIcon = wrap(Undo2);
/** Rehacer. */
export const RedoIcon = wrap(Redo2);
/** Engranaje: ajustes. */
export const SettingsIcon = wrap(Settings);
/** Temporizador. */
export const TimerIcon = wrap(Timer);
/** Métricas: barras. */
export const ChartIcon = wrap(ChartColumn);
/** Reproducir. */
export const PlayIcon = wrap(Play, true);
/** Pausa. */
export const PauseIcon = wrap(Pause);
/** Volver a empezar. */
export const ResetIcon = wrap(RotateCcw);
