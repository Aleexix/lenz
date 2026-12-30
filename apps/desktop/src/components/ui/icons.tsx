import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  BotMessageSquare,
  ChartColumn,
  ChevronRight,
  ChevronsDownUp,
  CircleCheck,
  CircleUser,
  Copy,
  Database,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus,
  FileText,
  FlaskConical,
  FolderCog,
  FolderPlus,
  FolderTree,
  Gauge,
  GitBranch,
  Globe,
  Group,
  ListTodo,
  LoaderCircle,
  Lock,
  Maximize2,
  MessageSquare,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scan,
  Search,
  Settings,
  ShieldQuestionMark,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareCheckBig,
  SquareKanban,
  SquareSlash,
  SquareTerminal,
  StickyNote,
  Timer,
  Trash2,
  Undo2,
  Waypoints,
  Workflow,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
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
export const ChatIcon = wrap(BotMessageSquare);
/** Globo de diálogo (una conversación de la lista). */
export const ConversationIcon = wrap(MessageSquare);
/** Rueda que gira (trabajando). */
export const SpinnerIcon = wrap(LoaderCircle);
/** Check en un círculo (terminó). */
export const DoneIcon = wrap(CircleCheck);
/** Cuadrado relleno (detener al agente). */
export const StopIcon = wrap(Square);
/** Lápiz (editar, renombrar). */
export const EditIcon = wrap(Pencil);
/** Caja de archivo (archivar). */
export const ArchiveIcon = wrap(Archive);
/** Tres puntos (más opciones). */
export const MoreIcon = wrap(Ellipsis);
/** Medidor (cuánto contexto lleva una conversación). */
export const ContextIcon = wrap(Gauge);
/** Escudo con pregunta (el agente pide permiso). */
export const PermissionIcon = wrap(ShieldQuestionMark);
/** Barra en un cuadro (comandos `/`). */
export const SlashIcon = wrap(SquareSlash);
/** Ventana de terminal con prompt. */
export const TerminalIcon = wrap(SquareTerminal);
/** Nodos conectados (el lienzo). */
export const CanvasIcon = wrap(Workflow);
/** Flecha hacia la derecha. */
export const ArrowRightIcon = wrap(ArrowRight);
export const ArrowUpIcon = wrap(ArrowUp);
export const ArrowDownIcon = wrap(ArrowDown);
export const ChevronRightIcon = wrap(ChevronRight);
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
export const AttachIcon = wrap(Paperclip);
export const ModelIcon = wrap(Sparkles);
export const AccountIcon = wrap(CircleUser);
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
/** Globo terráqueo (el navegador del agente). */
export const BrowserIcon = wrap(Globe);
/** Flecha a la izquierda (atrás). */
export const ArrowLeftIcon = wrap(ArrowLeft);
/** Flecha en círculo (recargar la página). */
export const ReloadIcon = wrap(RotateCw);
/** Puntero (tomar el control del navegador). */
export const PointerIcon = wrap(MousePointer2);
/** Dos hojas (copiar). */
export const CopyIcon = wrap(Copy);
/** Flecha saliendo de un cuadro (abrir afuera). */
export const ExternalIcon = wrap(ExternalLink);
/** Lupa con más (acercar). */
export const ZoomInIcon = wrap(ZoomIn);
/** Lupa con menos (alejar). */
export const ZoomOutIcon = wrap(ZoomOut);
