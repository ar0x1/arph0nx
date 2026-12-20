import { useEffect, useState } from 'react';
import { listApprovedTracks, type TrackFilterOptions } from '../services/trackService';
import { demoTracksFor } from '../data/demoCatalog';
import { withTimeout } from '../utils/withTimeout';
import { useApp } from '../app/appContext';
import type { ContentType, Track } from '../types/models';

interface SectionQuery {
  genreSlugs?: string[];
  contentTypes?: ContentType[];
  primaryGenre?: string;
  limit?: number;
  /** Skip network loading (e.g., demo-only rendering). */
  enabled?: boolean;
}

interface SectionState {
  tracks: Track[];
  loading: boolean;
  error: string | null;
}

function buildTasks(query: SectionQuery): TrackFilterOptions[] {
  const limit = query.limit ?? 8;
  const tasks: TrackFilterOptions[] = [];
  const base: TrackFilterOptions = { pageSize: limit };
  if (query.primaryGenre) base.primaryGenre = query.primaryGenre;

  if (query.genreSlugs && query.genreSlugs.length > 0) {
    for (const slug of query.genreSlugs) {
      tasks.push({ ...base, genreSlug: slug, pageSize: limit });
    }
  } else if (query.contentTypes && query.contentTypes.length > 0) {
    for (const ct of query.contentTypes) {
      tasks.push({ ...base, contentType: ct, pageSize: limit });
    }
  } else {
    tasks.push(base);
  }
  return tasks;
}

function demoItems(query: SectionQuery): Track[] {
  const limit = query.limit ?? 8;
  const out: Track[] = [];
  if (query.genreSlugs) {
    for (const slug of query.genreSlugs) out.push(...demoTracksFor({ genreSlug: slug, limit }));
  }
  if (query.contentTypes) {
    for (const ct of query.contentTypes) out.push(...demoTracksFor({ contentType: ct, limit }));
  }
  if (!query.genreSlugs && !query.contentTypes) {
    out.push(...demoTracksFor(query.primaryGenre ? { genreSlug: query.primaryGenre, limit } : { limit }));
  }
  return out.slice(0, limit);
}

/**
 * Loads a bounded section of the approved catalogue through trackService.
 * Merges clearly-labelled local demo entries only when the demo catalogue is
 * enabled (Firestore empty / forced in Settings).
 */
export function useSectionTracks(query: SectionQuery): SectionState {
  const { demoEnabled } = useApp();
  const limit = query.limit ?? 8;
  const enabled = query.enabled !== false;

  // Identity of the requested section; changes whenever the query changes.
  const key = JSON.stringify([
    query.genreSlugs ?? null,
    query.contentTypes ?? null,
    query.primaryGenre ?? null,
    limit,
    enabled,
    demoEnabled,
  ]);

  const [state, setState] = useState<SectionState>(() => ({
    tracks: demoEnabled ? demoItems(query) : [],
    loading: enabled,
    error: null,
  }));

  useEffect(() => {
    let cancelled = false;

    if (!enabled) {
      setState({ tracks: demoEnabled ? demoItems(query) : [], loading: false, error: null });
      return undefined;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));

    const tasks = buildTasks(query).map((opts) =>
      listApprovedTracks(opts)
        .then((res) => res.items)
        .catch(() => [] as Track[])
    );

    withTimeout(Promise.all(tasks), 9000, 'Section request timed out.')
      .then((pages) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const merged: Track[] = [];
        for (const page of pages) {
          for (const t of page) {
            if (!seen.has(t.id)) {
              seen.add(t.id);
              merged.push(t);
            }
          }
        }
        if (demoEnabled) {
          for (const t of demoItems(query)) {
            if (!seen.has(t.id)) {
              seen.add(t.id);
              merged.push(t);
            }
          }
        }
        setState({ tracks: merged.slice(0, limit), loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          tracks: demoEnabled ? demoItems(query) : [],
          loading: false,
          error: err instanceof Error ? err.message : 'Could not load this section.',
        });
      });

    return () => {
      cancelled = true;
    };
    // `key` captures query identity; `query` object itself is recreated per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}
