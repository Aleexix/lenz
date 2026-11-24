import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Bot,
  Box,
  Brain,
  Briefcase,
  Camera,
  Cloud,
  Code,
  Database,
  Fish,
  FlaskConical,
  Gamepad2,
  Globe,
  Heart,
  Leaf,
  Music,
  Palette,
  Rocket,
  Server,
  Shield,
  ShoppingBag,
  Smartphone,
  Sparkles,
  SquareTerminal,
  Star,
  Waves,
  Wrench,
  Zap,
} from "lucide-react";
import type { ProjectSymbol } from "./projects";

/** Ícono de Lucide de cada símbolo de proyecto (el nombre es el que se guarda en los ajustes). */
const SYMBOL_ICONS: Record<ProjectSymbol, LucideIcon> = {
  code: Code,
  terminal: SquareTerminal,
  rocket: Rocket,
  globe: Globe,
  server: Server,
  database: Database,
  phone: Smartphone,
  palette: Palette,
  book: BookOpen,
  bolt: Zap,
  leaf: Leaf,
  cube: Box,
  bot: Bot,
  flask: FlaskConical,
  star: Star,
  heart: Heart,
  game: Gamepad2,
  briefcase: Briefcase,
  shark: Fish,
  wrench: Wrench,
  waves: Waves,
  cart: ShoppingBag,
  cloud: Cloud,
  brain: Brain,
  shield: Shield,
  sparkles: Sparkles,
  camera: Camera,
  music: Music,
};

export function ProjectSymbolIcon({ name, size }: { name: ProjectSymbol; size: number }) {
  const Icon = SYMBOL_ICONS[name];
  return <Icon aria-hidden="true" width={size} height={size} strokeWidth={2} />;
}
