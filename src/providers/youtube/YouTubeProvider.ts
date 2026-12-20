/**
 * YouTubeProvider — YouTube Data API v3 integration for music discovery.
 *
 * Compliance (API_ARCHITECTURE.md):
 * - `search.list` with type=video, videoCategoryId=10 (Music) and targeted
 *   queries only. Bounded pages; every search reserves quota units first.
 * - Playback is the official YouTube embedded player (ads intact). No
 *   scraping, no cookies, no private endpoints, no media extraction.
 * - The API key is a referrer-restricted browser key (VITE_YOUTUBE_DATA_API_KEY),
 *   never committed — see PROVIDER_SETUP.md. When absent the adapter reports a
 *   clear 'not_configured' error so the UI can show setup instructions.
 * - Deterministic content rules pre-screen every result; nothing is ever
 *   auto-approved into the catalogue.
 */

import { CreatorPermission, PlaybackMode, RightsStatus, SourceProvider } from '../../types/models';
import {
  ProviderError,
  getYouTubeApiKey,
  type MusicProviderAdapter,
  type ProviderArtistSummary,
  type ProviderPage,
  type ProviderSearchParams,
  type ProviderSearchResult,
  type ProviderTrendParams,
  type ProviderTrackCandidate,
} from '../providerInterfaces';
import { judgeContent } from '../contentRules';
import {
  inferContentType,
  inferLanguage,
  mapQueryToGenre,
  slugToQuery,
} from '../genreMapping';
import {
  YT_SEARCH_UNITS,
  recordProviderError,
  recordProviderSuccess,
  reserveYtUnits,
} from '../providerStatus';

const YT_BASE = 'https://www.googleapis.com/youtube/v3';

interface YtThumbnails {
  default?: { url?: string };
  medium?: { url?: string };
  high?: { url?: string };
}

interface YtSearchItem {
  id?: { videoId?: string; channelId?: string };
  snippet?: {
    publishedAt?: string;
    channelId?: string;
    title?: string;
    description?: string;
    channelTitle?: string;
    liveBroadcastContent?: string;
    thumbnails?: YtThumbnails;
  };
}

interface YtSearchResponse {
  items?: YtSearchItem[];
  nextPageToken?: string;
  prevPageToken?: string;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

function errorMessage(body: YtSearchResponse | null, status: number): {
  kind: 'quota' | 'auth' | 'provider';
  message: string;
} {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const apiMessage = body?.error?.message ?? '';
  if (
    reason === 'quotaExceeded' ||
    reason === 'dailyLimitExceeded' ||
    reason === 'rateLimitExceeded' ||
    /quota/i.test(apiMessage)
  ) {
    return {
      kind: 'quota',
      message: 'YouTube API daily quota exceeded — discovery pauses until the quota resets (midnight Pacific).',
    };
  }
  if (status === 403 || reason === 'forbidden' || reason === 'keyInvalid' || status === 400) {
    return {
      kind: 'auth',
      message:
        'YouTube API rejected the key — check VITE_YOUTUBE_DATA_API_KEY and its HTTP-referrer restrictions (see PROVIDER_SETUP.md).',
    };
  }
  return {
    kind: 'provider',
    message: `YouTube Data API returned ${status}${apiMessage ? ` — ${apiMessage}` : ''}.`,
  };
}

export class YouTubeProvider implements MusicProviderAdapter {
  readonly id = SourceProvider.YOUTUBE;
  readonly displayName = 'YouTube Data API v3';
  readonly status = getYouTubeApiKey() ? ('ready' as const) : ('awaiting_credentials' as const);
  readonly supportsNativeAudio = false;
  readonly supportsEmbedVideo = true;
  readonly requiresServerCredentials = false;
  readonly notes = getYouTubeApiKey()
    ? 'Configured (referrer-restricted browser key). Search + metadata; playback via official embeds.'
    : 'Disconnected — set VITE_YOUTUBE_DATA_API_KEY in .env.local (see PROVIDER_SETUP.md).';

  private requireKey(): string {
    const key = getYouTubeApiKey();
    if (!key) {
      recordProviderError('youtube', 'not_configured', 'missing VITE_YOUTUBE_DATA_API_KEY');
      throw new ProviderError(
        'youtube',
        'not_configured',
        'YouTube Data API key not configured. Add VITE_YOUTUBE_DATA_API_KEY to .env.local — setup steps in PROVIDER_SETUP.md.'
      );
    }
    return key;
  }

  /** Reserve quota, perform a GET, parse the typed envelope, record health. */
  private async request<T>(
    path: string,
    params: Record<string, string | number | undefined>,
    units: number
  ): Promise<T> {
    const key = this.requireKey();
    const reserve = reserveYtUnits(units);
    if (!reserve.ok) {
      throw new ProviderError(
        'youtube',
        'quota',
        `YouTube daily quota nearly exhausted (${reserve.used}/${reserve.cap} units used today) — try again after midnight Pacific.`
      );
    }

    const url = new URL(`${YT_BASE}${path}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    url.searchParams.set('key', key);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let res: Response;
    try {
      res = await fetch(url.toString(), { signal: controller.signal });
    } catch (err) {
      recordProviderError('youtube', 'network', String(err));
      throw new ProviderError(
        'youtube',
        'network',
        'Could not reach the YouTube Data API — check your connection and retry.'
      );
    } finally {
      clearTimeout(timer);
    }

    let body: T & YtSearchResponse;
    try {
      body = (await res.json()) as T & YtSearchResponse;
    } catch {
      body = {} as T & YtSearchResponse;
    }

    if (!res.ok) {
      const { kind, message } = errorMessage(body, res.status);
      recordProviderError('youtube', kind, `HTTP ${res.status} ${body?.error?.errors?.[0]?.reason ?? ''}`.trim());
      throw new ProviderError('youtube', kind, message, res.status);
    }

    recordProviderSuccess('youtube');
    return body;
  }

  private normalize(
    item: YtSearchItem,
    intentQuery: string,
    intentGenre?: string
  ): ProviderTrackCandidate | null {
    const videoId = item.id?.videoId;
    const sn = item.snippet;
    if (!videoId || !sn?.title) return null;

    const verdict = judgeContent({
      title: sn.title,
      description: sn.description ?? '',
      channel: sn.channelTitle ?? '',
      // This adapter always filters server-side with videoCategoryId=10 (Music).
      youtubeCategoryId: '10',
    });
    if (verdict.verdict === 'reject') return null;

    const genreSlug = intentGenre || mapQueryToGenre(`${intentQuery} ${sn.title}`) || 'other';
    const artwork = sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || '';

    return {
      sourceProvider: SourceProvider.YOUTUBE,
      externalProviderId: videoId,
      originalSourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      title: sn.title.trim(),
      artistName: sn.channelTitle?.trim() || 'Unknown channel',
      artworkUrl: artwork,
      durationSec: undefined, // durations would cost an extra videos.list call; embeds report progress themselves
      attribution: `${sn.channelTitle ?? 'Unknown channel'} on YouTube`,
      suggestedGenres: [genreSlug],
      suggestedLanguage: inferLanguage(`${intentQuery} ${sn.title}`),
      contentType: inferContentType(`${intentQuery} ${sn.title}`),
      playbackMode: PlaybackMode.EMBED_VIDEO,
      playbackReference: `https://www.youtube.com/watch?v=${videoId}`,
      rightsStatus: RightsStatus.EMBED_ONLY,
      creatorPermission: CreatorPermission.UNKNOWN,
      publishedAt: sn.publishedAt,
      channel: sn.channelTitle,
      providerExtra: {
        channelId: sn.channelId ?? '',
        liveBroadcastContent: sn.liveBroadcastContent ?? 'none',
        youtubeMusicCategoryFilter: '10',
      },
      contentVerdict: verdict.verdict,
      contentReasons: verdict.reasons,
    };
  }

  private toPage(
    body: YtSearchResponse,
    intentQuery: string,
    intentGenre?: string
  ): ProviderPage {
    const items: ProviderTrackCandidate[] = [];
    for (const item of body.items ?? []) {
      const c = this.normalize(item, intentQuery, intentGenre);
      if (c) items.push(c);
    }
    return { items, nextCursor: body.nextPageToken ?? null };
  }

  async search(params: ProviderSearchParams): Promise<ProviderSearchResult> {
    const limit = Math.min(Math.max(params.limit ?? 12, 1), 25);
    const body = await this.request<YtSearchResponse>(
      '/search',
      {
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        maxResults: limit,
        q: params.query,
        order: params.order ?? 'relevance',
        pageToken: params.cursor || undefined,
        safeSearch: 'strict',
        publishedAfter: params.dateFrom ? `${params.dateFrom}T00:00:00Z` : undefined,
        publishedBefore: params.dateTo ? `${params.dateTo}T23:59:59Z` : undefined,
      },
      YT_SEARCH_UNITS
    );
    const page = this.toPage(body, params.query, params.genre);
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async trending(params: ProviderTrendParams = {}): Promise<ProviderPage> {
    // "Trending" on YouTube = newest music matching the intent (order=date).
    return this.discover({ ...params, order: params.order ?? 'date' });
  }

  async discover(params: ProviderTrendParams): Promise<ProviderPage> {
    const limit = Math.min(Math.max(params.limit ?? 12, 1), 25);
    const query = params.query || (params.genreSlug ? slugToQuery(params.genreSlug) : 'music');
    const body = await this.request<YtSearchResponse>(
      '/search',
      {
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        maxResults: limit,
        q: query,
        order: params.order ?? 'relevance',
        safeSearch: 'strict',
        publishedAfter: params.dateFrom ? `${params.dateFrom}T00:00:00Z` : undefined,
        publishedBefore: params.dateTo ? `${params.dateTo}T23:59:59Z` : undefined,
      },
      YT_SEARCH_UNITS
    );
    return this.toPage(body, query, params.genreSlug);
  }

  /** Channel search (type=channel, music category not applicable). */
  async searchArtists(query: string, limit = 8): Promise<ProviderArtistSummary[]> {
    const body = await this.request<YtSearchResponse>(
      '/search',
      {
        part: 'snippet',
        type: 'channel',
        maxResults: Math.min(Math.max(limit, 1), 25),
        q: query,
        safeSearch: 'strict',
      },
      YT_SEARCH_UNITS
    );
    return (body.items ?? [])
      .filter((i) => i.id?.channelId && i.snippet?.title)
      .map((i) => ({
        sourceProvider: SourceProvider.YOUTUBE,
        externalProviderId: i.id!.channelId as string,
        name: i.snippet!.title as string,
        handle: '',
        profileImage: i.snippet!.thumbnails?.default?.url || '',
        url: `https://www.youtube.com/channel/${i.id!.channelId}`,
      }));
  }

  async getArtist(externalId: string): Promise<ProviderArtistSummary | null> {
    const body = await this.request<{
      items?: Array<{
        id?: string;
        snippet?: { title?: string; description?: string; thumbnails?: YtThumbnails };
        statistics?: { subscriberCount?: string; videoCount?: string };
      }>;
    }>(
      '/channels',
      { part: 'snippet,statistics', id: externalId, maxResults: 1 },
      1
    );
    const c = body.items?.[0];
    if (!c?.id) return null;
    return {
      sourceProvider: SourceProvider.YOUTUBE,
      externalProviderId: c.id,
      name: c.snippet?.title ?? 'Unknown channel',
      handle: '',
      profileImage: c.snippet?.thumbnails?.default?.url || '',
      bio: c.snippet?.description,
      url: `https://www.youtube.com/channel/${c.id}`,
      trackCount: c.statistics?.videoCount ? Number(c.statistics.videoCount) : undefined,
    };
  }

  async getArtistTracks(externalId: string, limit = 12): Promise<ProviderPage> {
    const body = await this.request<YtSearchResponse>(
      '/search',
      {
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        channelId: externalId,
        maxResults: Math.min(Math.max(limit, 1), 25),
        order: 'date',
        safeSearch: 'strict',
      },
      YT_SEARCH_UNITS
    );
    return this.toPage(body, 'channel videos');
  }

  async getById(externalId: string): Promise<ProviderTrackCandidate | null> {
    const body = await this.request<{
      items?: YtSearchItem[];
    }>('/videos', { part: 'snippet', id: externalId, maxResults: 1 }, 1);
    const item = body.items?.[0];
    if (!item) return null;
    return this.normalize({ ...item, id: { videoId: externalId } }, '');
  }

  /** Cheap manual connectivity test (costs one search = 100 units, counted). */
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const result = await this.search({ query: 'music', limit: 1, order: 'relevance' });
      const ok = result.items.length > 0;
      return {
        ok,
        message: ok
          ? `YouTube API reachable — returned "${result.items[0].title}"`
          : 'YouTube API reachable but returned no items.',
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'YouTube connection test failed.',
      };
    }
  }
}

export const youtubeProvider = new YouTubeProvider();
