import { ADMIN_NAV_ITEM, NAV_ITEMS, type ViewKey } from '../../nav';

interface SidebarProps {
  view: ViewKey;
  onNavigate: (view: ViewKey) => void;
  isAdmin: boolean;
}

/**
 * Desktop left sidebar — minimal editorial navigation.
 * Hidden below lg; mobile uses TopBar + MobileNav instead.
 */
export function Sidebar({ view, onNavigate, isAdmin }: SidebarProps) {
  const items = isAdmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;

  return (
    <aside
      className="hidden lg:flex fixed left-0 top-0 bottom-0 w-52 z-40 flex-col border-r border-[#1E1E1E] bg-[#100F0E]"
      aria-label="Primary sidebar navigation"
    >
      <div className="h-16 flex items-center px-5 border-b border-[#1E1E1E]">
        <button
          type="button"
          onClick={() => onNavigate('discover')}
          className="font-display text-xl font-extrabold tracking-tight text-[#F4F0E7] cursor-pointer"
        >
          arph0nx
        </button>
      </div>

      <nav className="flex-1 py-4 px-3 space-y-0.5 overflow-y-auto" aria-label="Sections">
        {items.map((item) => {
          const active = view === item.key;
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer border-l-2 ${
                active
                  ? 'border-l-[#F4F0E7] bg-[#1A1817] text-[#F4F0E7]'
                  : 'border-l-transparent text-[#A7A094] hover:text-[#F4F0E7] hover:bg-[#151413]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#1E1E1E] space-y-1">
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#7A746C]">Developer</p>
        <p className="text-xs text-[#B6AFA2]">ar0x · A universe of music.</p>
      </div>
    </aside>
  );
}
