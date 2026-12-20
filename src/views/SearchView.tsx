import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Search as SearchIcon, X } from 'lucide-react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import {
  searchApprovedTracksPaged,
  type TrackSearchResult,
} from '../services/trackService';
import {
  CONTENT_TYPE_LABELS,
  ContentType,
  type Track,
} from '../types/models';
import { SectionHeader } from '../components/ui/SectionHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { TrackList } from '../components/TrackList';
import { Chip } from '../components/ui/Chip';
import { useProviderTracks } from '../hooks/useProviderTracks';
import { ProviderSection } from '../components/ProviderSection';

const PAGE_SIZE = 30;
const MAX_AUTO_PAGES = 5;

function dedupeTracks(list: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of list) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}

interface Suggestion {
  kind: 'genre' | 'title' | 'artist';
  value: string;
  label: string;
}

export function SearchView() {
  const app = useApp();
  const player = usePlayer();

  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [contentType, setContentType] = useState<ContentType | ''>('');
  const [language, setLanguage] = useState('');

  const [items, setItems] = useState<Track[]>([]);
  const [ytEnabled, setYtEnabled] = useState(false);
  const [cursor, setCursor] = useState<unknown | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  // Live provider search — Audius always (free), YouTube only when opted in.
  const hasProviderIntent = query.trim().length >= 2 || Boolean(genre);
  const audiusSearch = useProviderTracks({
    provider: 'audius',
    mode: query.trim().length >= 2 ? 'search' : 'discover',
    query: query.trim().length >= 2 ? query.trim() : undefined,
    genreSlug: genre || undefined,
    limit: 12,
    enabled: hasProviderIntent,
  });
  const ytSearch = useProviderTracks({
    provider: 'youtube',
    mode: query.trim().length >= 2 ? 'search' : 'discover',
    query: query.trim().length >= 2 ? query.trim() : undefined,
    genreSlug: genre || undefined,
    limit: 12,
    enabled: hasProviderIntent && ytEnabled,
  });
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(0);
  const [bounded, setBounded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const autoScanPagesRef = useRef(0);

  // Debounce free-text input.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(input.trim()), 300);
    return () => window.clearTimeout(t);
  }, [input]);

  // Genre cards across the app pre-seed this view.
  useEffect(() => {
    if (app.pendingSearchGenre) {
      setGenre(app.pendingSearchGenre);
      app.setPendingSearchGenre(null);
    }
  }, [app.pendingSearchGenre, app]);

  // Top-bar search box hands its text over to this view.
  useEffect(() => {
    if (app.pendingSearchQuery !== null) {
      const q = app.pendingSearchQuery;
      setInput(q);
      setQuery(q.trim());
      app.setPendingSearchQuery(null);
    }
  }, [app.pendingSearchQuery, app]);

  const filtersKey = JSON.stringify([query, genre, contentType, language]);

  const runSearch = useCallback(
    async (
      startCursor: unknown | null,
      accumulate: Track[],
      pagesScanned: number
    ): Promise<{ items: Track[]; result: TrackSearchResult; pages: number }> => {
      const result = await searchApprovedTracksPaged({
        query,
        genreSlug: genre || undefined,
        contentType: contentType || undefined,
        language: language || undefined,
        pageSize: PAGE_SIZE,
        cursor: startCursor,
      });
      const merged = dedupeTracks([...accumulate, ...result.items]);
      return { items: merged, result, pages: pagesScanned + 1 };
    },
    [query, genre, contentType, language]
  );

  // Reset + fetch on any filter change; auto-scan a bounded number of extra
  // pages when a text query has not matched yet (never the entire database).
  useEffect(() => {
    let cancelled = false;
    autoScanPagesRef.current = 0;
    setLoading(true);
    setScanning(false);
    setError(null);
    setScanned(0);

    const step = async (
      cur: unknown | null,
      acc: Track[],
      scannedTotal: number,
      pages: number
    ): Promise<void> => {
      const { items: merged, result, pages: nextPageCount } = await runSearch(
        cur,
        acc,
        pages
      );
      if (cancelled) return;

      const nextScanned = scannedTotal + result.scannedCount;
      setItems(merged);
      setCursor(result.lastCursor);
      setHasMore(result.hasMore);
      setScanned(nextScanned);
      setBounded(result.boundedScan);

      const shouldAutoScan =
        merged.length === 0 &&
        result.hasMore &&
        query.length > 0 &&
        autoScanPagesRef.current < MAX_AUTO_PAGES - 1;

      if (shouldAutoScan) {
        autoScanPagesRef.current += 1;
        setScanning(true);
        await step(result.lastCursor, merged, nextScanned, nextPageCount);
        if (!cancelled) setScanning(false);
        return;
      }

      if (!cancelled) setLoading(false);
    };

    step(null, [], 0, 0).catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : 'Search failed.');
      setLoading(false);
      setScanning(false);
    });

    return () => {
      cancelled = true;
    };
  }, [filtersKey, runSearch]);

  const loadMore = useCallback(async () => {
    if (!hasMore || loading) return;
    setLoading(true);
    setError(null);
    try {
      const { items: merged, result } = await runSearch(cursor, items, 0);
      setItems(merged);
      setCursor(result.lastCursor);
      setHasMore(result.hasMore);
      setScanned((s) => s + result.scannedCount);
      setBounded(result.boundedScan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more results.');
    } finally {
      setLoading(false);
    }
  }, [hasMore, loading, runSearch, cursor, items]);

  const clearFilters = () => {
    setInput('');
    setQuery('');
    setGenre('');
    setContentType('');
    setLanguage('');
  };

  const hasActiveFilters = Boolean(query || genre || contentType || language);

  // Suggestions: genre names + loaded catalogue titles/artists.
  const suggestions = useMemo<Suggestion[]>(() => {
    const needle = input.trim().toLowerCase();
    if (needle.length < 2) return [];
    const out: Suggestion[] = [];
    for (const g of app.genres) {
      if (g.name.toLowerCase().includes(needle) || g.slug.includes(needle)) {
        out.push({ kind: 'genre', value: g.slug, label: g.name });
      }
      if (out.length >= 4) break;
    }
    for (const t of app.tracks) {
      if (out.length >= 8) break;
      if (t.title.toLowerCase().includes(needle)) {
        out.push({ kind: 'title', value: t.title, label: t.title });
      } else if (t.artistName.toLowerCase().includes(needle)) {
        out.push({ kind: 'artist', value: t.artistName, label: t.artistName });
      }
    }
    return out;
  }, [input, app.genres, app.tracks]);

  const applySuggestion = (s: Suggestion) => {
    if (s.kind === 'genre') {
      setGenre(s.value);
      setInput('');
      setQuery('');
    } else {
      setInput(s.value);
      setQuery(s.value);
    }
    setShowSuggestions(false);
    setActiveSuggestion(-1);
  };

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (suggestions.length === 0 || !showSuggestions) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestion((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeSuggestion >= 0) {
      e.preventDefault();
      applySuggestion(suggestions[activeSuggestion]);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
      setActiveSuggestion(-1);
    }
  };

  const languageOptions = useMemo(() => {
    const set = new Set(app.tracks.map((t) => t.language).filter(Boolean));
    if (language) set.add(language);
    return [...set].sort();
  }, [app.tracks, language]);

  const activeFilterChips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (query) {
    activeFilterChips.push({ key: 'q', label: `Text: "${query}"`, clear: () => { setInput(''); setQuery(''); } });
  }
  if (genre) {
    const g = app.genres.find((x) => x.slug === genre);
    activeFilterChips.push({ key: 'g', label: `Genre: ${g?.name ?? genre}`, clear: () => setGenre('') });
  }
  if (contentType) {
    activeFilterChips.push({
      key: 'ct',
      label: `Type: ${CONTENT_TYPE_LABELS[contentType]}`,
      clear: () => setContentType(''),
    });
  }
  if (language) {
    activeFilterChips.push({ key: 'l', label: `Language: ${language}`, clear: () => setLanguage('') });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#262626] pb-5 space-y-4">
        <SectionHeader
          title="Search"
          subtitle="Titles, artists, genres, subgenres, languages, and tags — filtered server-side by Firestore and paginated, never by downloading the whole catalogue."
        />

        {/* Search input + suggestions */}
        <div className="relative">
          <div className="flex items-center border border-[#303030] bg-[#0F0F0F] px-3.5 py-2.5">
            <SearchIcon className="w-4 h-4 text-[#8C8C8C] mr-2.5 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setShowSuggestions(true);
                setActiveSuggestion(-1);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
              onKeyDown={onInputKeyDown}
              placeholder="Search by title, artist, genre, language, or tag…"
              aria-label="Search query"
              aria-autocomplete="list"
              aria-expanded={showSuggestions && suggestions.length > 0}
              role="combobox"
              className="w-full bg-transparent text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none"
            />
            {input && (
              <button
                type="button"
                onClick={() => {
                  setInput('');
                  setQuery('');
                }}
                aria-label="Clear search text"
                className="p-1 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {showSuggestions && suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Search suggestions"
              className="absolute z-20 left-0 right-0 top-full mt-1 border border-[#3A3A3A] bg-[#0F0F0F] shadow-2xl overflow-hidden"
            >
              {suggestions.map((s, idx) => (
                <li key={`${s.kind}-${s.value}`} role="option" aria-selected={idx === activeSuggestion}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applySuggestion(s)}
                    className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
                      idx === activeSuggestion ? 'bg-[#1A1A1A]' : 'hover:bg-[#141414]'
                    }`}
                  >
                    <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373] w-12 shrink-0">
                      {s.kind}
                    </span>
                    <span className="text-sm text-[#F5F5F5] truncate">{s.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="sr-only" htmlFor="search-genre">
            Genre filter
          </label>
          <select
            id="search-genre"
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
          >
            <option value="">All genres</option>
            {app.genres.map((g) => (
              <option key={g.id} value={g.slug}>
                {g.name}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="search-type">
            Content type filter
          </label>
          <select
            id="search-type"
            value={contentType}
            onChange={(e) => setContentType(e.target.value as ContentType | '')}
            className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
          >
            <option value="">All music content types</option>
            {Object.entries(CONTENT_TYPE_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="search-language">
            Language filter
          </label>
          <select
            id="search-language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
          >
            <option value="">All languages</option>
            {languageOptions.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>

        {/* Active filter chips */}
        {(activeFilterChips.length > 0 || scanning) && (
          <div className="flex flex-wrap items-center gap-2">
            {activeFilterChips.map((c) => (
              <span key={c.key} className="inline-flex items-center">
                <Chip label={c.label} active badge />
                <button
                  type="button"
                  onClick={c.clear}
                  aria-label={`Remove filter ${c.label}`}
                  className="-ml-0.5 px-1.5 py-1 text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-[11px] font-semibold underline underline-offset-4 text-[#D4D4D4] hover:text-[#F5F5F5] cursor-pointer"
              >
                Clear all filters
              </button>
            )}
            {scanning && (
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#9E9E9E]">
                Scanning pages…
              </span>
            )}
          </div>
        )}

        <p className="font-mono text-[11px] text-[#9E9E9E] tabular-nums" aria-live="polite">
          {loading && items.length === 0
            ? 'Searching…'
            : `${items.length} matching entr${items.length === 1 ? 'y' : 'ies'} · scanned ${scanned} of the catalogue`}
          {bounded && ' · bounded scan (indexes still deploying)'}
        </p>
      </div>

      {error && <ErrorState message={error} />}

      {loading && items.length === 0 && !error ? (
        <LoadingState message="Searching the approved catalogue…" />
      ) : items.length === 0 && !error ? (
        <EmptyState
          message={
            hasActiveFilters
              ? 'No approved entries match your current filters.'
              : 'Type something to search the approved catalogue.'
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="px-4 py-2 border border-[#F5F5F5] text-[#F5F5F5] text-xs font-semibold hover:bg-[#F5F5F5] hover:text-[#090909] cursor-pointer"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TrackList
            tracks={items}
            currentTrackId={player.currentTrack?.id ?? null}
            isPlaying={player.isPlaying}
            favoriteIds={app.favoriteIds}
            onPlay={(t) => player.playTrack(t, { queue: items, source: 'Search' })}
            onToggleFavorite={(t) => void app.toggleFavorite(t)}
            emptyMessage="No approved entries match your current search filter."
          />

          <div className="flex items-center justify-center gap-4 pt-2">
            {hasMore && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loading}
                className="px-5 py-2.5 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Loading…' : 'Load more results'}
              </button>
            )}
            {!hasMore && items.length > 0 && (
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                End of results
              </p>
            )}
          </div>
        </>
      )}

      {/* Live provider results — Audius is free/keyless and always on;
          YouTube is opt-in so API quota is only ever spent on demand. */}
      {hasProviderIntent ? (
        <div className="border-t border-[#1F1F1F] pt-7 space-y-8">
          <ProviderSection
            title="Live on Audius"
            subtitle="Real results from the official Audius API — streamed from source with attribution. These are not catalogue entries until an admin imports them."
            provider="audius"
            state={audiusSearch}
          />

          {ytEnabled ? (
            hasProviderIntent ? (
              <ProviderSection
                title="Live on YouTube"
                subtitle="YouTube Data API music search — official embedded playback with ads intact. Results are cached briefly to protect the daily quota."
                provider="youtube"
                state={ytSearch}
              />
            ) : (
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                Type a search (or pick a genre) to query YouTube.
              </p>
            )
          ) : (
            <div className="border border-dashed border-[#333333] bg-[#0D0D0D] p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F5F5F5]">Also search YouTube</p>
                <p className="text-xs text-[#9E9E9E] mt-0.5">
                  Uses ~100 units of the 10,000/day YouTube Data API quota (counted locally, never
                  over the safety cap). Results play through the official embedded player.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setYtEnabled(true)}
                className="px-4 py-2 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest border border-[#F5F5F5] hover:bg-white transition-colors cursor-pointer"
              >
                Search YouTube
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
