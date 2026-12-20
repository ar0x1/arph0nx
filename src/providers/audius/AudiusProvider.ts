/**
 * AudiusProvider — live, read-only Audius integration.
 *
 * Official API: https://docs.audius.co/api/  ·  base https://api.audius.co/v1
 * - Read-only endpoints require NO API key (optional free keys only raise rate
 *   limits; secret Bearer tokens are never placed in frontend code).
 * - Playback uses the official `/v1/tracks/{id}/stream` endpoint — audio is
 *   streamed directly from Audius, never downloaded or rehosted.
 * - Every response is normalized to ProviderTrackCandidate with attribution
 *   preserved, then run through the deterministic content rules.
 */

import {
  CreatorPermission,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
} from '../../types/models';
import {
  getAudiusAppName,
  getAudiusBaseUrl,
  ProviderError,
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
  mapAudiusGenre,
  mapQueryToGenre,
  slugToQuery,
  splitProviderTags,
} from '../genreMapping';
import { recordProviderError, recordProviderSuccess } from '../providerStatus';

/** Typed subset of the Audius track payload we consume. */
export interface AudiusTrack {
  id: string;
  title: string;
  description?: string | null;
  genre?: string | null;
  tags?: string | null;
  duration?: number;
  permalink?: string;
  release_date?: string | null;
  created_at?: string | null;
  mood?: string | null;
  bpm?: number | null;
  play_count?: number;
  repost_count?: number;
  favorite_count?: number;
  is_streamable?: boolean;
  is_available?: boolean;
  artwork?: Record<string, string> | null;
  stream?: { url?: string } | null;
  access?: { stream?: boolean; download?: boolean } | null;
  user?: {
    id?: string;
    name?: string;
    handle?: string;
    is_verified?: boolean;
    follower_count?: number;
    track_count?: number;
    profile_picture?: Record<string, string> | null;
  } | null;
}

interface AudiusEnvelope<T> {
  data?: T;
}

/** Refine the genre map with phonk-family tag/title signals (flagship first). */
function refineGenres(raw: AudiusTrack, intentGenre: string): string[] {
  const hay = `${raw.title ?? ''} ${raw.tags ?? ''} ${raw.description ?? ''}`.toLowerCase();
  const primary: string[] = [];
  if (/\bdrift phonk\b|\bdrift\b/.test(hay) && /phonk/.test(hay)) primary.push('drift-phonk');
  else if (/(brazilian phonk|baile)/.test(hay)) primary.push('brazilian-phonk');
  else if (/memphis/.test(hay) && /phonk/.test(hay)) primary.push('memphis-phonk');
  else if (/phonk/.test(hay)) primary.push('phonk');

  const fallback = intentGenre && intentGenre !== 'other' ? intentGenre : mapAudiusGenre(raw.genre);
  if (!primary.includes(fallback)) primary.push(fallback);
  if (primary.length === 0) primary.push('other');
  return primary.slice(0, 3);
}

function pickArtwork(artwork?: Record<string, string> | null): string {
  if (!artwork) return '';
  return artwork['1000x1000'] || artwork['480x480'] || artwork['150x150'] || '';
}

export class AudiusProvider implements MusicProviderAdapter {
  readonly id = SourceProvider.AUDIUS;
  readonly displayName = 'Audius Open API';
  readonly status = 'ready' as const;
  readonly supportsNativeAudio = true;
  readonly supportsEmbedVideo = false;
  readonly requiresServerCredentials = false;
  readonly notes =
    'Live read-only integration. No API key required; optional free keys raise rate limits. Playback via the official Audius stream endpoint.';

  private async request<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
    const base = getAudiusBaseUrl();
    const url = new URL(`${base}${path}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    url.searchParams.set('app_name', getAudiusAppName());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
    } catch (err) {
      recordProviderError('audius', 'network', String(err));
      throw new ProviderError(
        'audius',
        'network',
        'Could not reach the Audius API — check your connection and retry.'
      );
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 429) {
      recordProviderError('audius', 'rate_limit', 'HTTP 429');
      throw new ProviderError(
        'audius',
        'rate_limit',
        'Audius rate limit reached — wait a moment and retry.'
      );
    }
    if (!res.ok) {
      recordProviderError('audius', 'provider', `HTTP ${res.status}`);
      throw new ProviderError(
        'audius',
        'provider',
        `Audius API returned ${res.status} — try again shortly.`,
        res.status
      );
    }

    let body: AudiusEnvelope<T>;
    try {
      body = (await res.json()) as AudiusEnvelope<T>;
    } catch {
      recordProviderError('audius', 'provider', 'invalid JSON');
      throw new ProviderError('audius', 'provider', 'Audius returned an unreadable response.');
    }
    recordProviderSuccess('audius');
    return body.data as T;
  }

  private normalize(raw: AudiusTrack, intentQuery: string, intentGenre?: string): ProviderTrackCandidate | null {
    if (!raw || !raw.id || !raw.title) return null;

    const tags = splitProviderTags(raw.tags, 8);
    const genres = refineGenres(raw, intentGenre ?? mapQueryToGenre(intentQuery));
    const streamable =
      raw.is_streamable !== false && raw.access?.stream !== false && raw.is_available !== false;
    const permalink =
      raw.permalink && raw.permalink.startsWith('/')
        ? `https://audius.co${raw.permalink}`
        : `https://audius.co/track/${raw.id}`;
    const verdict = judgeContent({
      title: raw.title,
      description: raw.description ?? '',
      channel: raw.user?.name ?? raw.user?.handle ?? '',
      providerGenre: raw.genre ?? '',
      tags,
    });
    if (verdict.verdict === 'reject') return null;

    const handle = raw.user?.handle ? `@${raw.user.handle}` : '';
    const artistName = raw.user?.name?.trim() || handle.replace('@', '') || 'Unknown artist';

    return {
      sourceProvider: SourceProvider.AUDIUS,
      externalProviderId: raw.id,
      originalSourceUrl: permalink,
      title: raw.title.trim(),
      artistName,
      artworkUrl: pickArtwork(raw.artwork),
      durationSec: typeof raw.duration === 'number' && raw.duration > 0 ? raw.duration : undefined,
      attribution: `${artistName} ${handle ? `(${handle}) ` : ''}on Audius`,
      suggestedGenres: genres,
      suggestedLanguage: inferLanguage(intentQuery),
      contentType: inferContentType(`${intentQuery} ${tags.join(' ')}`),
      playbackMode: streamable ? PlaybackMode.NATIVE_AUDIO : PlaybackMode.EXTERNAL_LINK,
      playbackReference: streamable
        ? `${getAudiusBaseUrl()}/v1/tracks/${raw.id}/stream?app_name=${encodeURIComponent(getAudiusAppName())}`
        : '',
      // Official Audius API streaming is platform-licensed; per-creator
      // permission is not required because the API itself grants streaming.
      rightsStatus: streamable ? RightsStatus.LICENSED : RightsStatus.UNVERIFIED,
      creatorPermission: streamable ? CreatorPermission.NOT_REQUIRED : CreatorPermission.UNKNOWN,
      publishedAt: raw.release_date || raw.created_at || undefined,
      channel: handle || raw.user?.name || undefined,
      providerExtra: {
        audiusGenre: raw.genre ?? '',
        providerTags: tags.join(','),
        mood: raw.mood ?? '',
        bpm: raw.bpm ?? undefined,
        playCount: raw.play_count ?? undefined,
        repostCount: raw.repost_count ?? undefined,
        favoriteCount: raw.favorite_count ?? undefined,
        verified: raw.user?.is_verified ?? false,
        streamable,
      },
      contentVerdict: verdict.verdict,
      contentReasons: verdict.reasons,
    };
  }

  private toPage(raws: AudiusTrack[], intentQuery: string, intentGenre?: string): ProviderPage {
    const items: ProviderTrackCandidate[] = [];
    for (const raw of raws ?? []) {
      const c = this.normalize(raw, intentQuery, intentGenre);
      if (c) items.push(c);
    }
    return { items, nextCursor: null };
  }

  async search(params: ProviderSearchParams): Promise<ProviderSearchResult> {
    const limit = Math.min(Math.max(params.limit ?? 12, 1), 25);
    const data = await this.request<AudiusTrack[]>('/v1/tracks/search', {
      query: params.query,
      limit,
    });
    const page = this.toPage(data ?? [], params.query, params.genre);
    return { items: page.items, nextCursor: null };
  }

  async trending(params: ProviderTrendParams = {}): Promise<ProviderPage> {
    const limit = Math.min(Math.max(params.limit ?? 12, 1), 25);
    if (params.query || params.genreSlug) {
      return this.discover(params);
    }
    const data = await this.request<AudiusTrack[]>('/v1/tracks/trending', { limit });
    return this.toPage(data ?? [], 'trending');
  }

  async discover(params: ProviderTrendParams): Promise<ProviderPage> {
    const limit = Math.min(Math.max(params.limit ?? 12, 1), 25);
    const query = params.query || (params.genreSlug ? slugToQuery(params.genreSlug) : '');
    if (!query) return this.trending({ limit });
    const data = await this.request<AudiusTrack[]>('/v1/tracks/search', { query, limit });
    return this.toPage(data ?? [], query, params.genreSlug);
  }

  async searchArtists(query: string, limit = 8): Promise<ProviderArtistSummary[]> {
    const data = await this.request<AudiusTrack['user'][]>('/v1/users/search', {
      query,
      limit: Math.min(Math.max(limit, 1), 25),
    });
    return (data ?? [])
      .filter((u): u is NonNullable<typeof u> => Boolean(u && u.id))
      .map((u) => ({
        sourceProvider: SourceProvider.AUDIUS,
        externalProviderId: u.id as string,
        name: u.name || u.handle || 'Unknown',
        handle: u.handle ?? '',
        profileImage: u.profile_picture?.['480x480'] || u.profile_picture?.['150x150'] || '',
        url: `https://audius.co/${u.handle ?? ''}`.replace(/\/$/, ''),
        followerCount: u.follower_count,
        trackCount: u.track_count,
        isVerified: u.is_verified,
      }));
  }

  async getArtist(externalId: string): Promise<ProviderArtistSummary | null> {
    const u = await this.request<NonNullable<AudiusTrack['user']>>(`/v1/users/${externalId}`, {});
    if (!u || !u.id) return null;
    return {
      sourceProvider: SourceProvider.AUDIUS,
      externalProviderId: u.id,
      name: u.name || u.handle || 'Unknown',
      handle: u.handle ?? '',
      profileImage: u.profile_picture?.['480x480'] || u.profile_picture?.['150x150'] || '',
      url: `https://audius.co/${u.handle ?? ''}`.replace(/\/$/, ''),
      followerCount: u.follower_count,
      trackCount: u.track_count,
      isVerified: u.is_verified,
    };
  }

  async getArtistTracks(externalId: string, limit = 12): Promise<ProviderPage> {
    const data = await this.request<AudiusTrack[]>(`/v1/users/${externalId}/tracks`, {
      limit: Math.min(Math.max(limit, 1), 25),
    });
    return this.toPage(data ?? [], 'artist tracks');
  }

  async getById(externalId: string): Promise<ProviderTrackCandidate | null> {
    const raw = await this.request<AudiusTrack>(`/v1/tracks/${externalId}`, {});
    if (!raw || !raw.id) return null;
    return this.normalize(raw, '');
  }

  /** Cheap manual connectivity test used by the provider dashboard. */
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const data = await this.request<AudiusTrack[]>('/v1/tracks/trending', { limit: 1 });
      const ok = Array.isArray(data) && data.length > 0;
      return {
        ok,
        message: ok ? `Audius reachable — trending returned "${data[0].title}"` : 'Audius returned no items.',
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Audius test failed.' };
    }
  }
}

export const audiusProvider = new AudiusProvider();
