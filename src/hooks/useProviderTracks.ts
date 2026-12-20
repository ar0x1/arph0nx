/**
 * useProviderTracks — loads bounded provider result pages, normalizes them to
 * local Track records, and exposes loading / error / retry / quota state to
 * the discovery UI.
 *
 * - Results are cached in localStorage (short TTL) so repeated navigation
 *   never re-spends YouTube quota or re-hits Audius.
 * - When a provider is disconnected (missing key) the hook returns a clear
 *   error and an EMPTY track list — the UI must never fabricate tracks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { type Track } from '../types/models';
import { candidateToTrack, dedupeCandidates } from '../providers/discovery';
import {
  ProviderError,
  type ProviderErrorKind,
  type ProviderTrackCandidate,
} from '../providers/providerInterfaces';
import { audiusProvider } from '../providers/audius/AudiusProvider';
import { youtubeProvider } from '../providers/youtube/YouTubeProvider';
import { DISCOVERY_PRESETS } from '../providers/genreMapping';

const CACHE_KEY = 'arph0nx.discoveryCache';
const CACHE_TTL_MS = 20 * 60 * 1000;
const CACHE_MAX_ENTRIES = 40;

export type ProviderKey = 'audius' | 'youtube';

export interface UseProviderTracksOptions {
  provider: ProviderKey;
  mode: 'trending' | 'discover' | 'search';
  /** Free-text query (required for mode='search'). */
  query?: string;
  /** Genre slug from /genres taxonomy. */
  genreSlug?: string;
  /** DISCOVERY_PRESETS key — supplies query/genre/content-type intent. */
  preset?: string;
  limit?: number;
  order?: 'date' | 'relevance';
  enabled?: boolean;
}

export interface ProviderTracksState {
  tracks: Track[];
  /** Raw normalized candidates in the same order — used by the admin import. */
  candidates: ProviderTrackCandidate[];
  loading: boolean;
  error: string | null;
  errorKind: ProviderErrorKind | null;
  /** True when served from the local cache (no quota spent). */
  fromCache: boolean;
  fetchedAt: string | null;
  reload: () => void;
}

interface CacheEntry {
  at: number;
  tracks: Track[];
  /** Kept alongside tracks so the admin import works on cached results too. */
  candidates?: ProviderTrackCandidate[];
}

type CacheMap = Record<string, CacheEntry>;

function readCache(key: string): CacheEntry | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as CacheMap;
    const entry = map[key];
    if (!entry || !Array.isArray(entry.tracks)) return null;
    if (Date.now() - entry.at > CACHE_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeCache(key: string, tracks: Track[], candidates: ProviderTrackCandidate[]): void {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const map: CacheMap = raw ? (JSON.parse(raw) as CacheMap) : {};
    map[key] = { at: Date.now(), tracks, candidates };
    const keys = Object.keys(map);
    if (keys.length > CACHE_MAX_ENTRIES) {
      keys
        .sort((a, b) => (map[a]?.at ?? 0) - (map[b]?.at ?? 0))
        .slice(0, keys.length - CACHE_MAX_ENTRIES)
        .forEach((k) => delete map[k]);
    }
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // Storage failures are non-blocking.
  }
}

function localTracksFrom(candidates: ProviderTrackCandidate[]): Track[] {
  return candidates.map((c) => candidateToTrack(c));
}

export function clearProviderCache(): void {
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    // ignore
  }
}

export function useProviderTracks(options: UseProviderTracksOptions): ProviderTracksState {
  const {
    provider,
    mode,
    query,
    genreSlug,
    preset,
    limit = 12,
    order,
    enabled = true,
  } = options;

  const intent = preset ? DISCOVERY_PRESETS[preset] : undefined;
  const resolvedQuery = query ?? intent?.query;
  const resolvedGenre = genreSlug ?? intent?.genreSlug;

  const cacheKey = JSON.stringify({
    provider,
    mode,
    q: resolvedQuery ?? '',
    g: resolvedGenre ?? '',
    p: preset ?? '',
    l: limit,
    o: order ?? '',
  });

  const [tracks, setTracks] = useState<Track[]>([]);
  const [candidates, setCandidates] = useState<ProviderTrackCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ProviderErrorKind | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) {
      setTracks([]);
      setCandidates([]);
      setLoading(false);
      return;
    }

    const cached = readCache(cacheKey);
    if (cached && nonce === 0) {
      setTracks(cached.tracks);
      setCandidates(cached.candidates ?? []);
      setFromCache(true);
      setFetchedAt(new Date(cached.at).toISOString());
      setError(null);
      setErrorKind(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setErrorKind(null);
    setFromCache(false);

    (async () => {
      try {
        const adapter = provider === 'audius' ? audiusProvider : youtubeProvider;
        const effectiveQuery = resolvedQuery ?? '';

        let page;
        if (mode === 'search') {
          if (!effectiveQuery.trim()) {
            throw new ProviderError(provider, 'empty', 'Enter a search term.');
          }
          page = await adapter.search?.({
            query: effectiveQuery,
            genre: resolvedGenre,
            limit,
            order,
          });
        } else if (mode === 'trending') {
          page = await adapter.trending?.({ genreSlug: resolvedGenre, query: effectiveQuery || undefined, limit, order });
        } else {
          page = await adapter.discover?.({
            genreSlug: resolvedGenre,
            query: effectiveQuery || undefined,
            limit,
            order,
          });
        }

        if (!page) {
          throw new ProviderError(provider, 'provider', 'This provider is not available yet.');
        }

        const localCandidates = dedupeCandidates(page.items);
        const localTracks = localTracksFrom(localCandidates);

        if (!cancelled) {
          setTracks(localTracks);
          setCandidates(localCandidates);
          setFetchedAt(new Date().toISOString());
          writeCache(cacheKey, localTracks, localCandidates);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ProviderError) {
          setError(err.message);
          setErrorKind(err.kind);
        } else {
          setError(
            provider === 'audius'
              ? 'Audius is unreachable right now — retry in a moment.'
              : 'YouTube Data API request failed — retry in a moment.'
          );
          setErrorKind('network');
        }
        setTracks([]);
        setCandidates([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cacheKey, enabled, limit, mode, nonce, order, provider, resolvedGenre, resolvedQuery]);

  return { tracks, candidates, loading, error, errorKind, fromCache, fetchedAt, reload };
}
