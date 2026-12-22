/**
 * Application-wide state: navigation, auth, catalogue, library, and UI notices.
 * All Firestore access flows through src/services/* — never from components.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';
import {
  type Favorite,
  type Genre,
  type ListeningHistoryEntry,
  type Playlist,
  type Track,
  type UserProfile,
} from '../types/models';
import { doc, getDoc } from 'firebase/firestore';
import { db, testConnection, type ConnectionCheckResult } from '../services/firebase';
import { isBootstrappedAdmin, subscribeToAuthState } from '../services/authService';
import { getUserProfile } from '../services/userService';
import { listActiveGenres } from '../services/genreService';
import { listApprovedTracks } from '../services/trackService';
import { addFavorite, listFavorites, removeFavorite } from '../services/favoriteService';
import { listUserPlaylists } from '../services/playlistService';
import {
  listListeningHistory,
  recordListeningEvent,
  updateListeningProgress,
} from '../services/historyService';
import { historyWritePlan } from '../services/historyPolicy';
import {
  loadRecoPrefs,
  saveRecoPrefs,
  type DeviceRecoPrefs,
} from '../services/preferenceStore';
import { DEMO_TRACKS, isDemoTrack } from '../data/demoCatalog';
import { isDiscoveryTrackId } from '../providers/providerInterfaces';
import { withTimeout } from '../utils/withTimeout';
import { usePlayer } from '../player/playerContext';
import type { ViewKey } from '../nav';

export type DemoPref = 'auto' | 'on' | 'off';

interface AppContextValue {
  // Navigation
  view: ViewKey;
  navigate: (view: ViewKey) => void;

  // Auth
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  authModalOpen: boolean;
  openAuth: () => void;
  closeAuth: () => void;

  // Catalogue
  tracks: Track[];
  genres: Genre[];
  loadingCatalog: boolean;
  catalogError: string | null;
  reloadCatalog: () => Promise<void>;
  demoEnabled: boolean;
  demoPref: DemoPref;
  setDemoPref: (pref: DemoPref) => void;
  isDemo: (track: Track) => boolean;

  // Library
  favorites: Favorite[];
  favoriteIds: Set<string>;
  playlists: Playlist[];
  history: ListeningHistoryEntry[];
  refreshLibrary: () => Promise<void>;
  toggleFavorite: (track: Track) => Promise<void>;

  // Cross-view UI
  toast: string | null;
  notify: (message: string) => void;
  addToPlaylistTrack: Track | null;
  setAddToPlaylistTrack: (track: Track | null) => void;
  pendingSearchGenre: string | null;
  setPendingSearchGenre: (slug: string | null) => void;
  pendingSearchQuery: string | null;
  setPendingSearchQuery: (q: string | null) => void;
  connection: ConnectionCheckResult | null;

  // Discovery preferences (device-level, localStorage — see USER_PREFERENCES.md)
  recoPrefs: DeviceRecoPrefs;
  updateRecoPrefs: (patch: Partial<DeviceRecoPrefs>) => DeviceRecoPrefs;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEMO_PREF_KEY = 'arph0nx.demoContent';

function readDemoPref(): DemoPref {
  try {
    const raw = window.localStorage.getItem(DEMO_PREF_KEY);
    if (raw === 'on' || raw === 'off' || raw === 'auto') return raw;
  } catch {
    // ignore
  }
  return 'auto';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const player = usePlayer();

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

  const [toast, setToast] = useState<string | null>(null);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [pendingSearchGenre, setPendingSearchGenre] = useState<string | null>(null);
  const [pendingSearchQuery, setPendingSearchQuery] = useState<string | null>(null);
  const [demoPref, setDemoPrefState] = useState<DemoPref>(() =>
    typeof window === 'undefined' ? 'auto' : readDemoPref()
  );
  const [recoPrefs, setRecoPrefsState] = useState<DeviceRecoPrefs>(() =>
    typeof window === 'undefined'
      ? { subgenres: [], contentTypes: [], favoriteArtists: [], onboarded: false }
      : loadRecoPrefs()
  );

  // Admin = bootstrapped owner email OR an /admins/{uid} allowlist document
  // provisioned out-of-band via the Firebase Console. The frontend gate only
  // controls visibility — every admin read/write is enforced server-side by
  // firestore.rules (isAdmin()), never by this boolean.
  const [allowlistedAdmin, setAllowlistedAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setAllowlistedAdmin(false);
      return;
    }
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'admins', user.uid));
        if (!cancelled) setAllowlistedAdmin(snap.exists());
      } catch {
        if (!cancelled) setAllowlistedAdmin(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const isAdmin = isBootstrappedAdmin(user) || allowlistedAdmin;
  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.trackId)), [favorites]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3400);
  }, []);

  const setDemoPref = useCallback((pref: DemoPref) => {
    setDemoPrefState(pref);
    try {
      window.localStorage.setItem(DEMO_PREF_KEY, pref);
    } catch {
      // Non-blocking.
    }
  }, []);

  const updateRecoPrefs = useCallback((patch: Partial<DeviceRecoPrefs>) => {
    const next = saveRecoPrefs(patch);
    setRecoPrefsState(next);
    return next;
  }, []);

  const navigate = useCallback((next: ViewKey) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const reloadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      // The work promise applies state when it eventually resolves — even if
      // the timeout below fires first — so late-arriving data still shows up.
      const work = Promise.all([listActiveGenres(60), listApprovedTracks({ pageSize: 50 })]).then(
        ([activeGenres, approvedTracks]) => {
          setGenres(activeGenres);
          setTracks(approvedTracks.items);
          setCatalogError(null);
          setLoadingCatalog(false);
        }
      );
      await withTimeout(work, 9000, 'Firestore catalogue request timed out — check your connection.');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Could not load catalog.');
      setLoadingCatalog(false);
    }
  }, []);

  // Mirror the current user for stable callbacks.
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const refreshLibrary = useCallback(async (activeUser?: User | null) => {
    const target = activeUser !== undefined ? activeUser : userRef.current;
    if (!target) {
      setProfile(null);
      setFavorites([]);
      setPlaylists([]);
      setHistory([]);
      return;
    }
    try {
      const [prof, favs, pls, hist] = await Promise.all([
        getUserProfile(target.uid).catch(() => null),
        listFavorites(target.uid).catch(() => [] as Favorite[]),
        listUserPlaylists(target.uid).catch(() => [] as Playlist[]),
        listListeningHistory(target.uid).catch(() => [] as ListeningHistoryEntry[]),
      ]);
      setProfile(prof);
      setFavorites(favs);
      setPlaylists(pls);
      setHistory(hist);
    } catch {
      // Keep UI responsive; sections render their own empty states.
    }
  }, []);

  // Startup: connection check, catalogue, auth subscription.
  useEffect(() => {
    void testConnection().then(setConnection);
    void reloadCatalog();
    const unsub = subscribeToAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      void refreshLibrary(nextUser);
    });
    return unsub;
  }, [reloadCatalog, refreshLibrary]);

  // Listening history with write thresholds (historyPolicy): at most
  // start + one progress update + completion per track play — never a
  // Firestore write on every progress event. Verified emails only.
  const { currentTrack, status, elapsed, duration } = player;
  const historyEntryRef = useRef<{
    trackId: string;
    entryId: string;
    lastWritten: number;
    completed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!user?.emailVerified || !currentTrack) return;
    if (isDemoTrack(currentTrack) || isDiscoveryTrackId(currentTrack.id)) return;
    if (status !== 'playing' && status !== 'paused') return;

    const entry = historyEntryRef.current;
    const sameTrack = entry?.trackId === currentTrack.id;
    const plan = historyWritePlan(
      elapsed,
      duration,
      sameTrack,
      sameTrack ? entry.lastWritten : 0,
      sameTrack ? entry.completed : false
    );

    if (plan.shouldRecordStart) {
      if (status !== 'playing') return;
      // Reserve the slot synchronously so a fast track-skip cannot double-log.
      historyEntryRef.current = {
        trackId: currentTrack.id,
        entryId: '',
        lastWritten: 0,
        completed: false,
      };
      const track = currentTrack;
      void recordListeningEvent(user.uid, track, 0, false)
        .then((created) => {
          const cur = historyEntryRef.current;
          if (cur && cur.trackId === track.id) cur.entryId = created.id;
          return listListeningHistory(user.uid);
        })
        .then((latest) => setHistory(latest))
        .catch(() => {
          // Non-blocking history log.
        });
      return;
    }

    if (!sameTrack || !entry || !entry.entryId || entry.completed) return;

    if (plan.shouldComplete) {
      entry.completed = true;
      const entryId = entry.entryId;
      void updateListeningProgress(user.uid, entryId, Math.round(elapsed), true)
        .then(() => listListeningHistory(user.uid))
        .then((latest) => setHistory(latest))
        .catch(() => {
          // Non-blocking.
        });
      return;
    }

    if (plan.shouldWriteProgress) {
      entry.lastWritten = elapsed;
      const entryId = entry.entryId;
      void updateListeningProgress(user.uid, entryId, Math.round(elapsed), false).catch(() => {
        // Non-blocking.
      });
    }
  }, [user, currentTrack, status, elapsed, duration]);

  const toggleFavorite = useCallback(
    async (track: Track) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      if (!user.emailVerified) {
        notify('Verify your email first to save favorites.');
        return;
      }
      if (isDemoTrack(track)) {
        notify('Demo entries are local preview content and cannot be saved.');
        return;
      }
      if (isDiscoveryTrackId(track.id)) {
        notify('Discovery results are not catalogue entries yet — admins can import them into the catalogue first.');
        return;
      }
      try {
        if (favoriteIds.has(track.id)) {
          await removeFavorite(user.uid, track.id);
          setFavorites((prev) => prev.filter((f) => f.trackId !== track.id));
          notify(`Removed "${track.title}" from favorites.`);
        } else {
          const added = await addFavorite(user.uid, track);
          setFavorites((prev) => [added, ...prev]);
          notify(`Saved "${track.title}" to favorites.`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to update favorite.');
      }
    },
    [user, favoriteIds, notify]
  );

  // Demo catalogue: shown only when the live catalogue is empty (auto) or forced.
  const firestoreEmpty = !loadingCatalog && tracks.length === 0;
  const demoEnabled =
    demoPref === 'on' || (demoPref === 'auto' && (firestoreEmpty || Boolean(catalogError)));

  const catalogTracks = useMemo(() => {
    if (!demoEnabled) return tracks;
    const seen = new Set(tracks.map((t) => t.id));
    return [...tracks, ...DEMO_TRACKS.filter((t) => !seen.has(t.id))];
  }, [tracks, demoEnabled]);

  const value = useMemo<AppContextValue>(
    () => ({
      view,
      navigate,
      authReady,
      user,
      profile,
      isAdmin,
      authModalOpen,
      openAuth: () => setAuthModalOpen(true),
      closeAuth: () => setAuthModalOpen(false),
      tracks: catalogTracks,
      genres,
      loadingCatalog,
      catalogError,
      reloadCatalog,
      demoEnabled,
      demoPref,
      setDemoPref,
      isDemo: isDemoTrack,
      favorites,
      favoriteIds,
      playlists,
      history,
      refreshLibrary,
      toggleFavorite,
      toast,
      notify,
      addToPlaylistTrack,
      setAddToPlaylistTrack,
      pendingSearchGenre,
      setPendingSearchGenre,
      pendingSearchQuery,
      setPendingSearchQuery,
      connection,
      recoPrefs,
      updateRecoPrefs,
    }),
    [
      view,
      navigate,
      authReady,
      user,
      profile,
      isAdmin,
      authModalOpen,
      catalogTracks,
      genres,
      loadingCatalog,
      catalogError,
      reloadCatalog,
      demoEnabled,
      demoPref,
      setDemoPref,
      favorites,
      favoriteIds,
      playlists,
      history,
      refreshLibrary,
      toggleFavorite,
      toast,
      notify,
      addToPlaylistTrack,
      pendingSearchGenre,
      pendingSearchQuery,
      connection,
      recoPrefs,
      updateRecoPrefs,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within <AppProvider>');
  }
  return ctx;
}
