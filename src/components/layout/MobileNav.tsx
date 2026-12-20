import { ADMIN_NAV_ITEM, NAV_ITEMS, type ViewKey } from '../../nav';

interface MobileNavProps {
  view: ViewKey;
  onNavigate: (view: ViewKey) => void;
  isAdmin: boolean;
}

/**
 * Mobile / tablet navigation row. Horizontally scrollable inside its own
 * container so the page itself never scrolls sideways.
 */
export function MobileNav({ view, onNavigate, isAdmin }: MobileNavProps) {
  const items = isAdmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;

  return (
    <nav
      className="lg:hidden border-b border-[#1E1E1E] bg-[#0B0B0B] overflow-x-auto no-scrollbar"
      aria-label="Section navigation"
    >
      <div className="flex items-center gap-1 px-2 py-1.5 min-w-max">
        {items.map((item) => {
          const active = view === item.key;
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#F5F5F5] text-[#090909]'
                  : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
