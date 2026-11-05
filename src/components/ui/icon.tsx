import {
  BedDouble,
  Utensils,
  MapPin,
  Compass,
  Route,
  CalendarDays,
  Wallet,
  Ticket,
  Heart,
  Users,
  MessageCircle,
  Search,
  SlidersHorizontal,
  UserRound,
  Bell,
  Settings,
  Pencil,
  Trash2,
  ArrowRight,
  ArrowUpRight,
  Check,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  RefreshCw,
  Globe2,
} from "lucide-react";

/** Functional UI icons only. Brand and partner marks remain separate. */
export const iconMap = {
  hotel: BedDouble,
  restaurant: Utensils,
  place: MapPin,
  explore: Compass,
  itinerary: Route,
  date: CalendarDays,
  budget: Wallet,
  booking: Ticket,
  favorite: Heart,
  members: Users,
  chat: MessageCircle,
  search: Search,
  filter: SlidersHorizontal,
  account: UserRound,
  notification: Bell,
  settings: Settings,
  edit: Pencil,
  delete: Trash2,
  forward: ArrowRight,
  external: ArrowUpRight,
  done: Check,
  close: X,
  expand: ChevronDown,
  previous: ChevronLeft,
  next: ChevronRight,
  missingImage: ImageOff,
  retry: RefreshCw,
  language: Globe2,
} as const;
export type IconName = keyof typeof iconMap;
type Props = {
  name: IconName;
  size?: 16 | 18 | 20 | 22 | 24;
  className?: string;
};
/** Icons accompany text or a labeled button; the parent owns the accessible name. */
export function Icon({ name, size = 18, className }: Props) {
  const Glyph = iconMap[name];
  return (
    <Glyph
      data-tripmate-icon={name}
      size={size}
      strokeWidth={2}
      color="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    />
  );
}
