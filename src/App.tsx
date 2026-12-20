import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Search as SearchIcon, Settings as SettingsIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CONTENT_TYPE_LABELS,
  MUSIC_EDIT_TYPES,
  PHONK_GENRE_SLUGS,
  type ContentType,
  type Favorite,
  type Genre,
  type ListeningHistoryEntry,
  type Playlist,
  type Track,
  type UserProfile,
} from './types/models';
import { testConnection, type ConnectionCheckResult } from './services/firebase';
import { isBootstrappedAdmin, subscribeToAuthState } from './services/authService';
import { getUserProfile } from './services/userService';
import { listActiveGenres, upsertGenre } from './services/genreService';
import { listApprovedTracks } from './services/trackService';
import { addFavorite, listFavorites, removeFavorite } from './services/favoriteService';
import { listUserPlaylists } from './services/playlistService';
import { listListeningHistory, recordListeningEvent } from './services/historyService';
import { AuthModal } from './components/AuthModal';
import { TrackList } from './components/TrackList';
import { GlobalPlayerBar } from './components/GlobalPlayerBar';
import { LibraryView } from './components/LibraryView';
import { SettingsView } from './components/SettingsView';

type ViewKey = 'discover' | 'phonk' | 'genres' | 'search' | 'edits' | 'library' | 'settings';

const HERO_IMG = '/src/assets/images/hero_phonk_xerox_1797757503088.jpg';
const EDITS_IMG = '/src/assets/images/art_anime_edit_1797757502868.jpg';
const DRIFT_IMG = '/src/assets/images/art_drift_phonk_1797757504590.jpg';
const BRAZIL_IMG = '/src/assets/images/art_brazilian_phonk_1797757504148.jpg';

export default function App() {
  const [view, setView] = useState<ViewKey>('discover');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [connection, setConnection] = useState<ConnectionCheckResult | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<ListeningHistoryEntry[]>([]);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenreSlug, setSelectedGenreSlug] = useState<string>('');
  const [selectedContentType, setSelectedContentType] = useState<ContentType | ''>('');

  const [newGenreName, setNewGenreName] = useState('');
  const [newGenreDesc, setNewGenreDesc] = useState('');
  const [newGenreParent, setNewGenreParent] = useState('');
  const [genreNotice, setGenreNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const isAdmin = isBootstrappedAdmin(user);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.trackId)), [favorites]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const [activeGenres, approvedTracks] = await Promise.all([
        listActiveGenres(60),
        listApprovedTracks({ pageSize: 50 }),
      ]);
      setGenres(activeGenres);
      setTracks(approvedTracks.items);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Could not load catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const loadUserData = useCallback(async (activeUser: User | null) => {
    if (!activeUser) {
      setProfile(null);
      setFavorites([]);
      setPlaylists([]);
      setHistory([]);
      return;
    }
    try {
      const [prof, favs, pls, hist] = await Promise.all([
        getUserProfile(activeUser.uid).catch(() => null),
        listFavorites(activeUser.uid).catch(() => []),
        listUserPlaylists(activeUser.uid).catch(() => []),
        listListeningHistory(activeUser.uid).catch(() => []),
      ]);
      setProfile(prof);
      setFavorites(favs);
      setPlaylists(pls);
      setHistory(hist);
    } catch {
      // Keep UI responsive
    }
  }, []);

  useEffect(() => {
    void testConnection().then(setConnection);
    void loadCatalog();
    const unsub = subscribeToAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      void loadUserData(nextUser);
    });
    return unsub;
  }, [loadCatalog, loadUserData]);

  const phonkTracks = useMemo(
    () =>
      tracks.filter(
        (t) =>
          PHONK_GENRE_SLUGS.includes(t.primaryGenre) ||
          t.genres.some((g) => PHONK_GENRE_SLUGS.includes(g))
      ),
    [tracks]
  );

  const editTracks = useMemo(
    () => tracks.filter((t) => MUSIC_EDIT_TYPES.includes(t.contentType)),
    [tracks]
  );

  const filteredSearchTracks = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return tracks.filter((t) => {
      if (selectedGenreSlug && t.primaryGenre !== selectedGenreSlug && !t.genres.includes(selectedGenreSlug)) {
        return false;
      }
      if (selectedContentType && t.contentType !== selectedContentType) {
        return false;
      }
      if (!needle) return true;
      return (
        t.title.toLowerCase().includes(needle) ||
        t.artistName.toLowerCase().includes(needle) ||
        t.primaryGenre.toLowerCase().includes(needle) ||
        t.language.toLowerCase().includes(needle) ||
        t.tags.some((tag) => tag.toLowerCase().includes(needle))
      );
    });
  }, [tracks, searchQuery, selectedGenreSlug, selectedContentType]);

  const handlePlay = async (track: Track) => {
    if (currentTrack?.id === track.id) {
      setIsPlaying((p) => !p);
      return;
    }
    setCurrentTrack(track);
    setIsPlaying(true);
    if (user?.emailVerified) {
      try {
        await recordListeningEvent(user.uid, track, 0, false);
        const latest = await listListeningHistory(user.uid);
        setHistory(latest);
      } catch {
        // Non-blocking history log
      }
    }
  };

  const handleToggleFavorite = async (track: Track) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!user.emailVerified) {
      showToast('Verify your email first to save favorites.');
      return;
    }
    try {
      if (favoriteIds.has(track.id)) {
        await removeFavorite(user.uid, track.id);
        setFavorites((prev) => prev.filter((f) => f.trackId !== track.id));
        showToast(`Removed "${track.title}" from favorites.`);
      } else {
        const added = await addFavorite(user.uid, track);
        setFavorites((prev) => [added, ...prev]);
        showToast(`Saved "${track.title}" to favorites.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update favorite.');
    }
  };

  const handleSkip = (dir: -1 | 1) => {
    if (!currentTrack || tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === currentTrack.id);
    const nextIdx = (idx + dir + tracks.length) % tracks.length;
    setCurrentTrack(tracks[nextIdx]);
    setIsPlaying(true);
  };

  const handleCreateGenre = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setGenreNotice(null);
    try {
      const created = await upsertGenre({
        name: newGenreName,
        description: newGenreDesc,
        parentGenre: newGenreParent,
        isFeatured: false,
        isActive: true,
        sortOrder: 50,
      });
      setNewGenreName('');
      setNewGenreDesc('');
      setNewGenreParent('');
      await loadCatalog();
      setGenreNotice(`Added dynamic genre "${created.name}" (${created.slug}).`);
    } catch (err) {
      setGenreNotice(err instanceof Error ? err.message : 'Could not add genre.');
    }
  };

  return (
    <div className="min-h-screen bg-[#090909] text-[#F5F5F5] pb-20 relative">
      {/* Subtle monochrome scanned-paper grain layer */}
      <div className="pointer-events-none fixed inset-0 xerox-grain opacity-40 z-0" aria-hidden="true" />

      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-[#242424] bg-[#090909]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('discover')}
            className="font-display text-xl font-extrabold tracking-tight text-[#F5F5F5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            arph0nx
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#A3A3A3]" aria-label="Primary navigation">
            {(
              [
                ['discover', 'Discover'],
                ['phonk', 'Phonk'],
                ['genres', 'Genres'],
                ['edits', 'Edits'],
                ['library', 'Library'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                  view === key
                    ? 'text-[#F5F5F5] border-b border-[#F5F5F5]'
                    : 'hover:text-[#F5F5F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => (user ? setView('settings') : setAuthModalOpen(true))}
              className="px-4 py-2 text-xs font-semibold bg-[#F5F5F5] text-[#090909] hover:bg-[#DFDFDF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {!authReady ? 'Account' : user ? profile?.displayName || 'Account' : 'Sign in'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 py-8 space-y-10">
        {/* Compact workspace utility row (mobile nav + Search + Settings access) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E1E1E] pb-4">
          <div className="flex md:hidden flex-wrap items-center gap-3 text-xs font-medium text-[#A3A3A3]">
            {(
              [
                ['discover', 'Discover'],
                ['phonk', 'Phonk'],
                ['genres', 'Genres'],
                ['edits', 'Edits'],
                ['library', 'Library'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`whitespace-nowrap cursor-pointer ${
                  view === key ? 'text-[#F5F5F5] underline underline-offset-4' : 'hover:text-[#F5F5F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 ml-auto w-full sm:w-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setView('search');
              }}
              className="flex items-center border border-[#2C2C2C] bg-[#0F0F0F] px-3 py-1.5 flex-1 sm:w-72"
            >
              <SearchIcon className="w-4 h-4 text-[#8C8C8C] shrink-0 mr-2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => {
                  if (view !== 'search') setView('search');
                }}
                placeholder="Search tracks, artists, genres"
                aria-label="Search music catalog"
                className="w-full bg-transparent text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none"
              />
            </form>

            <button
              type="button"
              onClick={() => setView('settings')}
              aria-label="Open Settings"
              className={`px-3 py-1.5 border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                view === 'settings'
                  ? 'border-[#F5F5F5] bg-[#F5F5F5] text-[#090909]'
                  : 'border-[#2C2C2C] text-[#D4D4D4] hover:border-[#F5F5F5]'
              }`}
            >
              <SettingsIcon className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 border border-[#F5F5F5] bg-[#0F0F0F] px-4 py-2.5 text-xs text-[#F5F5F5]">
            {toast}
          </div>
        )}

        {catalogError && (
          <div className="border border-[#525252] bg-[#141414] p-4 text-xs text-[#F5F5F5]">
            {catalogError}
          </div>
        )}

        {/* DISCOVER */}
        {view === 'discover' && (
          <div className="space-y-12">
            <section className="grid grid-cols-1 lg:grid-cols-12 border border-[#262626] bg-[#0D0D0D] items-stretch overflow-hidden">
              <div className="lg:col-span-5 p-8 sm:p-10 flex flex-col justify-between gap-8">
                <div className="space-y-4">
                  <p className="text-xs text-[#A3A3A3] tracking-wide">
                    Independent music archive by ar0x
                  </p>
                  <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] text-balance">
                    A universe of music.
                  </h1>
                  <p className="text-sm text-[#B8B8B8] leading-relaxed max-w-md">
                    Built on Cloud Firestore and Firebase Authentication. Phonk leads the catalog
                    alongside lo-fi, Hindi and English releases, electronic music, and music-focused
                    edits—excluding non-music clutter.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setView('phonk')}
                    className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Explore Phonk Universe
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('settings')}
                    className="px-5 py-2.5 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Firebase Foundation
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 relative min-h-[260px] lg:min-h-[380px] bg-[#141414] border-t lg:border-t-0 lg:border-l border-[#262626]">
                <img
                  src={HERO_IMG}
                  alt="Monochrome high-contrast night expressway and drift coupe"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover grayscale contrast-125"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090909]/75 via-transparent to-transparent pointer-events-none" />
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">Catalog</h2>
                  <p className="text-xs text-[#9E9E9E] mt-1">
                    Approved public music entries · <span className="font-mono tabular-nums">{tracks.length}</span> loaded
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('search')}
                  className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
                >
                  Filter catalog
                </button>
              </div>

              {loadingCatalog ? (
                <p className="text-sm text-[#8C8C8C] py-8">Loading Firestore catalog…</p>
              ) : (
                <TrackList
                  tracks={tracks}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  favoriteIds={favoriteIds}
                  onPlay={handlePlay}
                  onToggleFavorite={handleToggleFavorite}
                  emptyMessage={
                    isAdmin
                      ? 'Catalog is empty. Open Settings and click "Seed starter catalog" to populate 23 genres and 7 reference entries.'
                      : 'No approved catalog entries have been published yet.'
                  }
                />
              )}
            </section>
          </div>
        )}

        {/* PHONK UNIVERSE */}
        {view === 'phonk' && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 border border-[#262626] bg-[#0D0D0D] overflow-hidden">
              <div className="p-8 space-y-3 flex flex-col justify-center">
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Phonk Universe</h2>
                <p className="text-sm text-[#B3B3B3] leading-relaxed max-w-md">
                  Flagship genre cluster spanning Phonk, Drift Phonk, Brazilian Phonk, and Memphis Phonk.
                </p>
                <p className="text-xs font-mono text-[#9E9E9E] tabular-nums">
                  {phonkTracks.length} approved entries
                </p>
              </div>
              <div className="grid grid-cols-2 border-t md:border-t-0 md:border-l border-[#262626]">
                <img
                  src={DRIFT_IMG}
                  alt="Drift Phonk monochrome tire smoke illustration"
                  referrerPolicy="no-referrer"
                  className="w-full h-48 md:h-full object-cover grayscale contrast-125 border-r border-[#262626]"
                />
                <img
                  src={BRAZIL_IMG}
                  alt="Brazilian Phonk monochrome speaker tower illustration"
                  referrerPolicy="no-referrer"
                  className="w-full h-48 md:h-full object-cover grayscale contrast-125"
                />
              </div>
            </div>

            <TrackList
              tracks={phonkTracks}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              favoriteIds={favoriteIds}
              onPlay={handlePlay}
              onToggleFavorite={handleToggleFavorite}
              emptyMessage="No Phonk entries seeded yet. Administrators can seed starter records in Settings."
            />
          </div>
        )}

        {/* GENRES */}
        {view === 'genres' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-5">
              <div>
                <h2 className="text-3xl font-bold tracking-tight">Genres</h2>
                <p className="text-sm text-[#A3A3A3] mt-1">
                  Dynamic taxonomy stored in Firestore. Administrators can add new categories without code changes.
                </p>
              </div>
              <span className="font-mono text-xs text-[#9E9E9E] tabular-nums">
                {genres.length} active
              </span>
            </div>

            {genres.length === 0 ? (
              <div className="border border-[#262626] bg-[#0F0F0F] p-8 text-sm text-[#A3A3A3]">
                No genre documents found yet in Firestore. Seed the 23 starter music categories in Settings.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#262626]">
                {genres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setSelectedGenreSlug(g.slug);
                      setView('search');
                    }}
                    className="text-left p-6 border-r border-b border-[#262626] bg-[#0C0C0C] hover:bg-[#141414] transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-lg font-bold text-[#F5F5F5]">{g.name}</h3>
                      <span className="font-mono text-[11px] text-[#737373]">{g.slug}</span>
                    </div>
                    <p className="text-xs text-[#9E9E9E] leading-relaxed">{g.description}</p>
                    {g.parentGenre && (
                      <p className="text-[11px] text-[#737373]">Subgenre of {g.parentGenre}</p>
                    )}
                  </button>
                ))}
              </div>
            )}

            {isAdmin && (
              <form
                onSubmit={handleCreateGenre}
                className="max-w-xl border border-[#262626] bg-[#0F0F0F] p-6 space-y-4"
              >
                <h3 className="text-lg font-bold">Add dynamic genre (Admin)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={newGenreName}
                    onChange={(e) => setNewGenreName(e.target.value)}
                    placeholder="Genre name (e.g. Wave)"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                  <input
                    value={newGenreParent}
                    onChange={(e) => setNewGenreParent(e.target.value)}
                    placeholder="Parent slug (optional)"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                </div>
                <input
                  required
                  value={newGenreDesc}
                  onChange={(e) => setNewGenreDesc(e.target.value)}
                  placeholder="Short description"
                  className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                />
                {genreNotice && <p className="text-xs text-[#E5E5E5]">{genreNotice}</p>}
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] cursor-pointer"
                >
                  Save genre to Firestore
                </button>
              </form>
            )}
          </div>
        )}

        {/* SEARCH */}
        {view === 'search' && (
          <div className="space-y-6">
            <div className="border-b border-[#262626] pb-5 space-y-4">
              <h2 className="text-3xl font-bold tracking-tight">Search</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Title, artist, language, or tag"
                  className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
                />
                <select
                  value={selectedGenreSlug}
                  onChange={(e) => setSelectedGenreSlug(e.target.value)}
                  className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
                >
                  <option value="">All genres</option>
                  {genres.map((g) => (
                    <option key={g.id} value={g.slug}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedContentType}
                  onChange={(e) => setSelectedContentType(e.target.value as ContentType | '')}
                  className="px-3.5 py-2.5 bg-[#0F0F0F] border border-[#303030] text-sm text-[#F5F5F5]"
                >
                  <option value="">All music content types</option>
                  {Object.entries(CONTENT_TYPE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-[#9E9E9E] font-mono tabular-nums">
                {filteredSearchTracks.length} matching approved entries
              </p>
            </div>

            <TrackList
              tracks={filteredSearchTracks}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              favoriteIds={favoriteIds}
              onPlay={handlePlay}
              onToggleFavorite={handleToggleFavorite}
              emptyMessage="No approved entries match your current search filter."
            />
          </div>
        )}

        {/* MUSIC EDITS */}
        {view === 'edits' && (
          <div className="space-y-8">
            <div className="relative border border-[#262626] overflow-hidden min-h-[220px] flex items-end">
              <img
                src={EDITS_IMG}
                alt="Monochrome grainy anime viaduct frame"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover grayscale contrast-125"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090909] via-[#090909]/60 to-transparent" />
              <div className="relative p-8 space-y-2">
                <h2 className="text-3xl font-extrabold tracking-tight">Music Edits</h2>
                <p className="text-sm text-[#D4D4D4] max-w-xl">
                  Anime edits, automotive and drift edits, and cinematic cuts featuring music. Gaming, vlogs, and unrelated videos are strictly excluded.
                </p>
              </div>
            </div>

            <TrackList
              tracks={editTracks}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              favoriteIds={favoriteIds}
              onPlay={handlePlay}
              onToggleFavorite={handleToggleFavorite}
              emptyMessage="No music edits available yet."
            />
          </div>
        )}

        {/* LIBRARY */}
        {view === 'library' && (
          <LibraryView
            user={user}
            favorites={favorites}
            history={history}
            playlists={playlists}
            tracks={tracks}
            onRequireAuth={() => setAuthModalOpen(true)}
            onRefreshLibrary={() => loadUserData(user)}
            onSelectTrack={handlePlay}
          />
        )}

        {/* SETTINGS */}
        {view === 'settings' && (
          <SettingsView
            user={user}
            profile={profile}
            connection={connection}
            onRequireAuth={() => setAuthModalOpen(true)}
            onCatalogUpdated={loadCatalog}
            onProfileUpdated={() => loadUserData(user)}
          />
        )}

        <footer className="border-t border-[#1F1F1F] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#737373]">
          <p>arph0nx · Developed by ar0x</p>
          <p>A universe of music.</p>
        </footer>
      </main>

      <GlobalPlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        isFavorite={Boolean(currentTrack && favoriteIds.has(currentTrack.id))}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onPrev={() => handleSkip(-1)}
        onNext={() => handleSkip(1)}
        onToggleFavorite={() => currentTrack && handleToggleFavorite(currentTrack)}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => showToast('Signed in to arph0nx.')}
      />
    </div>
  );
}
