import {
  Clapperboard,
  Compass,
  Flame,
  LayoutGrid,
  Library,
  Radar,
  Search,
  Settings,
  Shield,
  type LucideIcon,
} from 'lucide-react';

export type ViewKey =
  | 'discover'
  | 'phonk'
  | 'discovery'
  | 'genres'
  | 'search'
  | 'edits'
  | 'library'
  | 'settings'
  | 'admin';

export interface NavItem {
  key: ViewKey;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'discover', label: 'Discover', icon: Compass },
  { key: 'discovery', label: 'Discovery', icon: Radar },
  { key: 'phonk', label: 'Phonk', icon: Flame },
  { key: 'genres', label: 'Genres', icon: LayoutGrid },
  { key: 'search', label: 'Search', icon: Search },
  { key: 'edits', label: 'Edits', icon: Clapperboard },
  { key: 'library', label: 'Library', icon: Library },
  { key: 'settings', label: 'Settings', icon: Settings },
];

export const ADMIN_NAV_ITEM: NavItem = { key: 'admin', label: 'Admin', icon: Shield };
