/**
 * MusicDiscoveryService — the centralized discovery engine (Milestone 3).
 *
 * Coordinates every connected provider behind one API:
 *  - multi-provider fan-out (Audius + YouTube) with partial-failure tolerance
 *  - search by text / artist / title, genre, language, content type
 *  - latest releases and trending (only where the provider supports it)
 *  - date-range bounds where provider metadata supports them
 *  - unified normalized result items that always identify their source
 *  - deterministic music-only re-screening with the admin rule config
 *  - duplicate flagging (catalogue identity + cross-provider) — flags only,
 *    never merges
 *  - request deduplication, short-lived result caching, bounded limits
 *  - discovery activity logging (browser-local, no Firestore changes)
 *
 * Zero-cost by construction: no background jobs, no proxies, no paid calls.
 * YouTube quota is reserved inside the adapter before every request.
 */

import { ContentType, PlaybackMode, type Track } from '../types/models';
import { audiusProvider } from '../providers/audius/AudiusProvider';
import { youtubeProvider } from '../providers/youtube/YouTubeProvider';
import { candidateToTrack, dedupeCandidates } from '../providers/discovery';
import {
  judgeContent,
  loadContentRuleConfig,
  type ContentVerdict,
} from '../providers/contentRules';
import {
  languageMatches,
  mapQueryToGenre,
  slugToQuery,
} from '../providers/genreMapping';
import {
  ProviderError,
  getYouTubeApiKey,
  type ProviderTrackCandidate,
} from '../providers/providerInterfaces';
import { appendDiscoveryLog, type DiscoveryLogMode } from './discoveryLog';
import { flagDiscoveryDuplicates, type IdentityMatch } from './duplicateDetection';

export type DiscoveryProviderKey = 'audius' | 'youtube';
export type DiscoveryMode = DiscoveryLogMode; // 'search' | 'latest' | 'trending'

export interface DiscoveryQuery {
  /** Free text — matches title/artist/provider metadata. */
  text?: string;
  /** Providers to query (default: both; YouTube only when configured). */
  providers?: DiscoveryProviderKey[];
  genreSlug?: string;
  language?: string;
  contentType?: ContentType | '';
  mode?: DiscoveryMode;
  /** Inclusive YYYY-MM-DD publication bounds. */
  dateFrom?: string;
  dateTo?: string;
  /** Bounded per-provider page size (clamped by settings). */
  limitPerProvider?: number;
  /** Provider cursors for the next page (YouTube pageToken). */
  cursors?: Partial<Record<DiscoveryProviderKey, string>>;
}

export type DiscoveryAvailability = 'streamable' | 'embed' | 'external' | 'unavailable';

export interface DiscoveryItem {
  /** Unified normalized record (local, moderationStatus=pending). */
  track: Track;
  /** Original provider metadata, preserved verbatim. */
  candidate: ProviderTrackCandidate;
  provider: DiscoveryProviderKey;
  providerLabel: 'Audius' | 'YouTube';
  availability: DiscoveryAvailability;
  contentVerdict: ContentVerdict;
  contentReasons: string[];
  /** Exact normalized identity already in the loaded catalogue (human check). */
  catalogueMatches: IdentityMatch[];
  /** Same identity appears under another provider in this result set. */
  crossProviderDuplicate: boolean;
}

export interface DiscoveryProviderOutcome {
  provider: DiscoveryProviderKey;
  ok: boolean;
  itemCount: number;
  nextCursor: string | null;
  error?: string;
  errorKind?: string;
}

export interface DiscoveryResultSet {
  query: DiscoveryQuery;
  items: DiscoveryItem[];
  outcomes: DiscoveryProviderOutcome[];
  warnings: string[];
  searchedAt: string;
  durationMs: number;
}

export interface DiscoverySettings {
  /** Max results requested per provider per search (1–25). */
  limitPerProvider: number;
  /** Debounce for the discovery search input (ms). */
  debounceMs: number;
  /** Result cache TTL (ms) — repeated identical searches spend no quota. */
  cacheTtlMs: number;
}

export const DEFAULT_DISCOVERY_SETTINGS: DiscoverySettings = {
  limitPerProvider: 12,
  debounceMs: 400,
  cacheTtlMs: 10 * 60 * 1000,
};

const SETTINGS_KEY = 'arph0nx.discoverySettings';

export function getDiscoverySettings(): DiscoverySettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_DISCOVERY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DiscoverySettings>;
    return {
      limitPerProvider: clampInt(parsed.limitPerProvider, 1, 25, DEFAULT_DISCOVERY_SETTINGS.limitPerProvider),
      debounceMs: clampInt(parsed.debounceMs, 150, 2000, DEFAULT_DISCOVERY_SETTINGS.debounceMs),
      cacheTtlMs: clampInt(parsed.cacheTtlMs, 60_000, 60 * 60 * 1000, DEFAULT_DISCOVERY_SETTINGS.cacheTtlMs),
    };
  } catch {
    return { ...DEFAULT_DISCOVERY_SETTINGS };
  }
}

export function saveDiscoverySettings(patch: Partial<DiscoverySettings>): DiscoverySettings {
  const next = { ...getDiscoverySettings(), ...patch };
  const clamped: DiscoverySettings = {
    limitPerProvider: clampInt(next.limitPerProvider, 1, 25, 12),
    debounceMs: clampInt(next.debounceMs, 150, 2000, 400),
    cacheTtlMs: clampInt(next.cacheTtlMs, 60_000, 60 * 60 * 1000, 600_000),
  };
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(clamped));
  } catch {
    // non-blocking
  }
  return clamped;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(Math.max(n, min), max);
}

// ---------------------------------------------------------------------------
// Request deduplication + short-lived cache
// ---------------------------------------------------------------------------

const inflight = new Map<string, Promise<DiscoveryResultSet>>();
const resultCache = new Map<string, { at: number; result: DiscoveryResultSet }>();
const CACHE_MAX = 30;

function cacheKey(query: DiscoveryQuery): string {
  return JSON.stringify([
    query.text ?? '',
    query.providers ?? ['audius', 'youtube'],
    query.genreSlug ?? '',
    query.language ?? '',
    query.contentType ?? '',
    query.mode ?? 'search',
    query.dateFrom ?? '',
    query.dateTo ?? '',
    query.limitPerProvider ?? 0,
    query.cursors ?? {},
  ]);
}

/** Drop stale cache entries (call rarely — cheap). */
function trimCache(): void {
  if (resultCache.size <= CACHE_MAX) return;
  const keys = [...resultCache.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [k] of keys.slice(0, resultCache.size - CACHE_MAX)) resultCache.delete(k);
}

export function clearDiscoveryCache(): void {
  resultCache.clear();
  inflight.clear();
}

// ---------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------

function augmentQueryWithLanguage(text: string, language?: string): string {
  if (!language || language === 'Other' || language === 'Unknown') return text;
  const t = text.trim();
  const l = language.trim().toLowerCase();
  if (!l) return t;
  if (t.toLowerCase().includes(l)) return t;
  return t ? `${t} ${l}` : l;
}

function effectiveProviderQuery(query: DiscoveryQuery): string {
  let text = (query.text ?? '').trim();
  if (!text && query.genreSlug) text = slugToQuery(query.genreSlug);
  if (!text && query.mode === 'trending') text = 'music';
  return augmentQueryWithLanguage(text, query.language);
}

function inDateRange(publishedAt: string | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  if (!publishedAt) return false; // bounds requested but no date metadata → exclude honestly
  const day = publishedAt.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function genreMatches(suggested: string[], genreSlug?: string): boolean {
  if (!genreSlug) return true;
  if (genreSlug === 'phonk') {
    // Flagship family filter: any phonk-family slug counts.
    return suggested.some((g) => g.includes('phonk'));
  }
  return suggested.some((g) => g === genreSlug);
}

function contentTypeMatches(actual: ContentType, filter?: ContentType | ''): boolean {
  if (!filter) return true;
  if (actual === filter) return true;
  // Edit family: an 'edit' filter accepts any edit subtype.
  const isEdit = (c: ContentType) =>
    c === ContentType.MUSIC_EDIT ||
    c === ContentType.ANIME_EDIT ||
    c === ContentType.AUTOMOTIVE_DRIFT_EDIT ||
    c === ContentType.CINEMATIC_MUSIC_EDIT;
  if (filter === ContentType.MUSIC_EDIT) return isEdit(actual);
  return false;
}

function availabilityOf(candidate: ProviderTrackCandidate): DiscoveryAvailability {
  switch (candidate.playbackMode) {
    case PlaybackMode.NATIVE_AUDIO:
      return 'streamable';
    case PlaybackMode.EMBED_VIDEO:
      return 'embed';
    case PlaybackMode.EXTERNAL_LINK:
      return 'external';
    default:
      return 'unavailable';
  }
}

// ---------------------------------------------------------------------------
// Provider fan-out
// ---------------------------------------------------------------------------

interface RawProviderResult {
  provider: DiscoveryProviderKey;
  candidates: ProviderTrackCandidate[];
  nextCursor: string | null;
  error?: { kind: string; message: string };
}

async function queryProvider(
  provider: DiscoveryProviderKey,
  query: DiscoveryQuery,
  limit: number
): Promise<RawProviderResult> {
  const text = effectiveProviderQuery(query);
  const mode = query.mode ?? 'search';

  try {
    if (provider === 'audius') {
      let page;
      if (mode === 'trending') {
        page = await audiusProvider.trending({
          genreSlug: query.genreSlug,
          query: query.text?.trim() || undefined,
          limit,
        });
      } else {
        // 'search' and 'latest' both go through Audius search (no trending
        // ordering endpoint); 'latest' is sorted client-side by release date.
        page = await audiusProvider.discover({
          genreSlug: query.genreSlug,
          query: text || undefined,
          limit,
          order: mode === 'latest' ? 'date' : 'relevance',
        });
      }
      return { provider, candidates: page.items, nextCursor: null };
    }

    // YouTube
    if (!getYouTubeApiKey()) {
      return {
        provider,
        candidates: [],
        nextCursor: null,
        error: {
          kind: 'not_configured',
          message:
            'YouTube Data API key not configured — add VITE_YOUTUBE_DATA_API_KEY (see PROVIDER_SETUP.md).',
        },
      };
    }
    const ytPage = await youtubeProvider.search({
      query: text || 'music',
      genre: query.genreSlug,
      limit,
      order: mode === 'latest' ? 'date' : mode === 'trending' ? 'relevance' : 'relevance',
      cursor: query.cursors?.youtube || undefined,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    });
    return { provider, candidates: ytPage.items, nextCursor: ytPage.nextCursor };
  } catch (err) {
    if (err instanceof ProviderError) {
      return {
        provider,
        candidates: [],
        nextCursor: null,
        error: { kind: err.kind, message: err.message },
      };
    }
    return {
      provider,
      candidates: [],
      nextCursor: null,
      error: { kind: 'network', message: err instanceof Error ? err.message : 'Provider request failed.' },
    };
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface RunDiscoveryOptions {
  /** Loaded catalogue used to flag identity duplicates (optional). */
  catalogue?: Track[];
  /** Bypass cache (manual refresh). */
  force?: boolean;
}

export async function runDiscovery(
  query: DiscoveryQuery,
  options: RunDiscoveryOptions = {}
): Promise<DiscoveryResultSet> {
  const settings = getDiscoverySettings();
  const limit = clampInt(query.limitPerProvider ?? settings.limitPerProvider, 1, 25, 12);
  const normalized: DiscoveryQuery = { ...query, limitPerProvider: limit };
  const key = cacheKey(normalized);
  const startedAt = Date.now();

  // 2) Short-lived cache: identical recent searches spend no quota.
  if (!options.force && !query.cursors?.youtube) {
    const hit = resultCache.get(key);
    if (hit && Date.now() - hit.at < settings.cacheTtlMs) {
      return applyFlags(hit.result, options.catalogue ?? []);
    }
  }

  // 1) In-flight deduplication: identical concurrent searches share one raw
  //    call; duplicate flags are applied per-caller after the await.
  let run = inflight.get(key);
  if (!run) {
    run = buildRawResult(normalized, startedAt, key);
    const tracked = run;
    inflight.set(key, tracked);
    tracked.then(
      () => inflight.delete(key),
      () => inflight.delete(key)
    );
  }

  const raw = await run;
  return applyFlags(raw, options.catalogue ?? []);
}

async function buildRawResult(
  normalized: DiscoveryQuery,
  startedAt: number,
  key: string
): Promise<DiscoveryResultSet> {
  const query = normalized;
  {
    const providers: DiscoveryProviderKey[] =
      query.providers && query.providers.length > 0 ? query.providers : ['audius', 'youtube'];
    const mode = query.mode ?? 'search';

    const limit = normalized.limitPerProvider ?? 12;
    const rawResults = await Promise.all(
      providers.map((p) => queryProvider(p, normalized, limit))
    );

    const outcomes: DiscoveryProviderOutcome[] = [];
    const warnings: string[] = [];
    const allCandidates: ProviderTrackCandidate[] = [];

    const rules = loadContentRuleConfig();

    for (const raw of rawResults) {
      if (raw.error) {
        outcomes.push({
          provider: raw.provider,
          ok: false,
          itemCount: 0,
          nextCursor: null,
          error: raw.error.message,
          errorKind: raw.error.kind,
        });
        warnings.push(
          raw.error.kind === 'not_configured'
            ? `${raw.provider === 'audius' ? 'Audius' : 'YouTube'}: disconnected — ${raw.error.message}`
            : `${raw.provider === 'audius' ? 'Audius' : 'YouTube'}: ${raw.error.message}`
        );
        continue;
      }

      // Deterministic re-screen with the admin rule config + honest context.
      const kept: ProviderTrackCandidate[] = [];
      for (const c of dedupeCandidates(raw.candidates)) {
        const verdict = judgeContent(
          {
            title: c.title,
            channel: c.channel ?? c.artistName,
            providerGenre:
              typeof c.providerExtra?.audiusGenre === 'string' ? c.providerExtra.audiusGenre : '',
            tags:
              typeof c.providerExtra?.providerTags === 'string'
                ? c.providerExtra.providerTags.split(',')
                : [],
            youtubeCategoryId:
              typeof c.providerExtra?.youtubeMusicCategoryFilter === 'string'
                ? c.providerExtra.youtubeMusicCategoryFilter
                : undefined,
            contentType: c.contentType,
            language: c.suggestedLanguage,
          },
          rules
        );
        if (verdict.verdict === 'reject') continue;
        kept.push({
          ...c,
          contentVerdict: verdict.verdict,
          contentReasons: verdict.reasons,
        });
      }

      // Metadata filters (genre / language / content type / date range).
      const filtered = kept.filter((c) => {
        if (!genreMatches(c.suggestedGenres, query.genreSlug)) return false;
        if (query.language && !languageMatches(c.suggestedLanguage, query.language)) return false;
        if (query.contentType && !contentTypeMatches(c.contentType, query.contentType)) return false;
        if (!inDateRange(c.publishedAt, query.dateFrom, query.dateTo)) return false;
        return true;
      });

      outcomes.push({
        provider: raw.provider,
        ok: true,
        itemCount: filtered.length,
        nextCursor: raw.nextCursor,
      });
      allCandidates.push(...filtered);
    }

    // Cross-provider identity dedupe: same provider+id already collapsed;
    // identical identities across providers are KEPT but flagged (never merged).
    const unique = dedupeCandidates(allCandidates);

    // Unified normalized items (original order preserved).
    let items: DiscoveryItem[] = unique.map((c) => {
      const track = candidateToTrack(c);
      return {
        track,
        candidate: c,
        provider: (c.sourceProvider === 'audius' ? 'audius' : 'youtube') as DiscoveryProviderKey,
        providerLabel: c.sourceProvider === 'audius' ? 'Audius' : 'YouTube',
        availability: availabilityOf(c),
        contentVerdict: c.contentVerdict ?? 'uncertain',
        contentReasons: c.contentReasons ?? [],
        catalogueMatches: [],
        crossProviderDuplicate: false,
      };
    });

    // Latest → newest publication first (provider metadata only, never invented).
    if (mode === 'latest') {
      items = [...items].sort((a, b) => {
        const da = a.candidate.publishedAt ?? '';
        const db = b.candidate.publishedAt ?? '';
        if (da === db) return 0;
        if (!da) return 1;
        if (!db) return -1;
        return db.localeCompare(da);
      });
    }

    if (mode === 'trending') {
      const yt = outcomes.find((o) => o.provider === 'youtube' && o.ok);
      if (yt) {
        warnings.push(
          'YouTube Data API has no trending endpoint — YouTube results are relevance-ordered, not ranked popularity.'
        );
      }
    }

    const result: DiscoveryResultSet = {
      query: normalized,
      items,
      outcomes,
      warnings,
      searchedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };

    appendDiscoveryLog({
      mode,
      text: (query.text ?? '').slice(0, 120),
      genreSlug: query.genreSlug ?? '',
      language: query.language ?? '',
      contentType: query.contentType ?? '',
      providers,
      resultCount: items.length,
      okProviders: outcomes.filter((o) => o.ok).length,
      failedProviders: outcomes.filter((o) => !o.ok).length,
      durationMs: result.durationMs,
      error: outcomes.find((o) => !o.ok)?.error,
    });

    resultCache.set(key, { at: Date.now(), result });
    trimCache();
    return result;
  };
}

/** Apply catalogue/cross-provider duplicate flags (fresh on every read). */
function applyFlags(result: DiscoveryResultSet, catalogue: Track[]): DiscoveryResultSet {
  // Always recompute when there is anything to flag: ≥2 items (cross-provider
  // identity) or a catalogue to compare against.
  if (result.items.length < 2 && catalogue.length === 0) {
    return result;
  }
  const { catalogueMatches, crossProviderIds } = flagDiscoveryDuplicates(
    result.items.map((i) => ({ title: i.track.title, artistName: i.track.artistName })),
    catalogue
  );
  return {
    ...result,
    items: result.items.map((item, index) => ({
      ...item,
      catalogueMatches: catalogueMatches.get(index) ?? [],
      crossProviderDuplicate: crossProviderIds.has(index),
    })),
  };
}

/** Manual refresh helper used by the panel's Refresh action. */
export function refreshDiscovery(): void {
  clearDiscoveryCache();
}

/** Build a DiscoveryItem from a stored track + candidate pair (UI glue). */
export function toDiscoveryItem(
  track: Track,
  candidate: ProviderTrackCandidate
): DiscoveryItem {
  return {
    track,
    candidate,
    provider: candidate.sourceProvider === 'audius' ? 'audius' : 'youtube',
    providerLabel: candidate.sourceProvider === 'audius' ? 'Audius' : 'YouTube',
    availability: availabilityOf(candidate),
    contentVerdict: candidate.contentVerdict ?? 'uncertain',
    contentReasons: candidate.contentReasons ?? [],
    catalogueMatches: [],
    crossProviderDuplicate: false,
  };
}

/** Genre filter value used by the panel when the user picks a preset query. */
export function genreSlugFromText(text: string): string {
  return mapQueryToGenre(text);
}
