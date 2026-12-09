import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRight,
  Bot,
  ChartColumn,
  ChevronsDownUp,
  Database,
  Eye,
  EyeOff,
  FilePlus,
  FileText,
  FlaskConical,
  FolderCog,
  FolderPlus,
  FolderTree,
  GitBranch,
  Group,
  ListTodo,
  Lock,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pin,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Settings,
  SlidersHorizontal,
  SquareCheckBig,
  SquareKanban,
  SquareTerminal,
  StickyNote,
  Timer,
  Trash2,
  Undo2,
  Waypoints,
  Workflow,
  X,
  Zap,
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
/** Rama de git (el panel de git). */
export const GitIcon = wrap(GitBranch);
/** Los agentes del lienzo. */
export const AgentsIcon = wrap(Bot);
/** Lista de tareas. */
export const TasksIcon = wrap(ListTodo);
/** Actividad reciente. */
export const ActivityIcon = wrap(Activity);
/** Hoja con texto (la vista Notas). */
export const NotesIcon = wrap(FileText);
/** Archivo con un más (nueva nota). */
export const NewNoteIcon = wrap(FilePlus);
/** Carpeta con un más (nueva carpeta). */
export const NewFolderIcon = wrap(FolderPlus);
/** Carpeta con engranaje (cambiar la carpeta de notas). */
export const FolderSettingsIcon = wrap(FolderCog);
/** Flechas que se juntan (plegar todo). */
export const CollapseAllIcon = wrap(ChevronsDownUp);
/** Chincheta (notas fijadas). */
export const PinIcon = wrap(Pin);
/** Barras de mayor a menor (cambiar el orden). */
export const SortIcon = wrap(ArrowDownWideNarrow);
/** Ocultar la barra lateral izquierda. */
export const SidebarIcon = wrap(PanelLeftClose);
/** Mostrar la barra lateral izquierda. */
export const SidebarOpenIcon = wrap(PanelLeftOpen);
/** Puntos unidos (el grafo de notas). */
export const GraphIcon = wrap(Waypoints);
/** Marco (encuadrar todo a la vista). */
export const FitIcon = wrap(Scan);
/** Flechas en círculo (actualizar). */
export const RefreshIcon = wrap(RefreshCw);
/** Ventana de terminal con prompt. */
export const TerminalIcon = wrap(SquareTerminal);
/** Nodos conectados (el lienzo). */
export const CanvasIcon = wrap(Workflow);
/** Flecha hacia la derecha. */
export const ArrowRightIcon = wrap(ArrowRight);
/** Columnas de un tablero (la vista Tablero). */
export const BoardIcon = wrap(SquareKanban);
/** Tarea: casilla marcada. */
export const TaskIcon = wrap(SquareCheckBig);
/** Nota adhesiva. */
export const NoteIcon = wrap(StickyNote);
/** Agrupar en un squad. */
export const GroupIcon = wrap(Group);
/** Más. */
export const PlusIcon = wrap(Plus);
/** Papelera (eliminar). */
export const TrashIcon = wrap(Trash2);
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

export const OptionsIcon = wrap(SlidersHorizontal);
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
/** Una base de datos (Integración DPA). */
export const DatabaseIcon = wrap(Database);
/** Mostrar un dato oculto (el token). */
export const EyeIcon = wrap(Eye);
/** Ocultarlo. */
export const EyeOffIcon = wrap(EyeOff);
/** Laboratorio. */
export const LabIcon = wrap(FlaskConical);
/** Solo lectura. */
export const LockIcon = wrap(Lock);
/** Automático. */
export const AutoIcon = wrap(Zap);
