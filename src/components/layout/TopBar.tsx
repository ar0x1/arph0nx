import { Search as SearchIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { UserProfile } from '../../types/models';

interface TopBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmitSearch: () => void;
  onHome: () => void;
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  onAccountClick: () => void;
}

/** Consistent top navigation: brand (mobile), search, account. */
export function TopBar({
  query,
  onQueryChange,
  onSubmitSearch,
  onHome,
  authReady,
  user,
  profile,
  onAccountClick,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#2B2825] bg-[#0C0B0A]/95 backdrop-blur-sm">
      <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-8">
        <button
          type="button"
          onClick={onHome}
          className="lg:hidden font-display text-xl font-extrabold tracking-tight text-[#F4F0E7] whitespace-nowrap shrink-0 cursor-pointer"
          aria-label="arph0nx home"
        >
          arph0nx
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch();
          }}
          role="search"
          className="flex items-center border border-[#33302D] bg-[#141312] px-3 py-1.5 flex-1 max-w-md ml-auto"
        >
          <SearchIcon className="w-4 h-4 text-[#908981] shrink-0 mr-2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search tracks, artists, genres…"
            aria-label="Search music catalog"
            className="w-full bg-transparent text-xs text-[#F4F0E7] placeholder:text-[#7A746C] focus:outline-none"
          />
        </form>

        <button
          type="button"
          onClick={onAccountClick}
          className="px-3 sm:px-4 py-2 text-xs font-semibold bg-[#F4F0E7] text-[#0C0B0A] hover:bg-[#ECE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {!authReady ? 'Account' : user ? profile?.displayName || 'Account' : 'Sign in'}
        </button>
      </div>
    </header>
  );
}
