/**
 * useDiscovery — React binding for the centralized MusicDiscoveryService.
 *
 * Runs a discovery query (multi-provider), exposes unified items + per-provider
 * outcomes/warnings, loading/error state, and a manual reload. Results are
 * deduplicated and cached inside the service, so repeated mounts of the same
 * query never re-spend provider quota.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Track } from '../types/models';
import {
  runDiscovery,
  type DiscoveryItem,
  type DiscoveryProviderOutcome,
  type DiscoveryQuery,
} from '../services/musicDiscoveryService';

export interface UseDiscoveryState {
  items: DiscoveryItem[];
  outcomes: DiscoveryProviderOutcome[];
  warnings: string[];
  loading: boolean;
  /** Fatal error (unexpected — per-provider failures arrive in outcomes). */
  error: string | null;
  searchedAt: string | null;
  durationMs: number;
  reload: () => void;
}

export function useDiscovery(
  query: DiscoveryQuery,
  options: { enabled?: boolean; catalogue?: Track[] } = {}
): UseDiscoveryState {
  const { enabled = true, catalogue } = options;

  // Stable key so object-literal callers don't loop.
  const queryKey = JSON.stringify([
    query.text ?? '',
    query.providers ?? null,
    query.genreSlug ?? '',
    query.language ?? '',
    query.contentType ?? '',
    query.mode ?? 'search',
    query.dateFrom ?? '',
    query.dateTo ?? '',
    query.limitPerProvider ?? 0,
  ]);

  const [items, setItems] = useState<DiscoveryItem[]>([]);
  const [outcomes, setOutcomes] = useState<DiscoveryProviderOutcome[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedAt, setSearchedAt] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [nonce, setNonce] = useState(0);
  const aliveRef = useRef(true);
  const catalogueRef = useRef<Track[] | undefined>(catalogue);
  catalogueRef.current = catalogue;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setOutcomes([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const parsed = JSON.parse(queryKey) as unknown[];
    const q: DiscoveryQuery = {
      text: (parsed[0] as string) || undefined,
      providers: (parsed[1] as DiscoveryQuery['providers']) ?? undefined,
      genreSlug: (parsed[2] as string) || undefined,
      language: (parsed[3] as string) || undefined,
      contentType: (parsed[4] as DiscoveryQuery['contentType']) || undefined,
      mode: (parsed[5] as DiscoveryQuery['mode']) ?? 'search',
      dateFrom: (parsed[6] as string) || undefined,
      dateTo: (parsed[7] as string) || undefined,
      limitPerProvider: (parsed[8] as number) || undefined,
    };

    runDiscovery(q, { catalogue: catalogueRef.current, force: nonce > 0 })
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setOutcomes(result.outcomes);
        setWarnings(result.warnings);
        setSearchedAt(result.searchedAt);
        setDurationMs(result.durationMs);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setItems([]);
        setError(err instanceof Error ? err.message : 'Discovery request failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [queryKey, enabled, nonce]);

  return { items, outcomes, warnings, loading, error, searchedAt, durationMs, reload };
}
