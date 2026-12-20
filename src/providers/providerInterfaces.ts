/**
 * Music Provider Adapter Architecture
 *
 * Defines strict compliance-first interfaces for authorized external providers.
 * No scraping, no ad-bypassing, no unauthorized audio downloads, no cookie collection.
 * Providers requiring credentials remain marked 'planned' until configured server-side.
 */

import {
  ContentType,
  CreatorPermission,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
} from '../types/models';

export type ProviderConnectionState =
  | 'ready'
  | 'awaiting_credentials'
  | 'planned'
  | 'disabled';

export interface ProviderTrackCandidate {
  sourceProvider: SourceProvider;
  externalProviderId: string;
  originalSourceUrl: string;
  title: string;
  artistName: string;
  artworkUrl: string;
  durationSec?: number;
  attribution: string;
  suggestedGenres: string[];
  suggestedLanguage: string;
  contentType: ContentType;
  playbackMode: PlaybackMode;
  playbackReference: string;
  rightsStatus: RightsStatus;
  creatorPermission: CreatorPermission;
  /** ISO publication date when the provider supplies one (YouTube `publishedAt`). */
  publishedAt?: string;
  /** Channel / handle display name (YouTube channelTitle, Audius handle). */
  channel?: string;
  /** Extra provider metadata kept for the admin review UI (never persisted verbatim). */
  providerExtra?: Record<string, string | number | boolean | undefined>;
  /** Deterministic content-screening verdict (see contentRules.ts). */
  contentVerdict?: 'reject' | 'uncertain' | 'pass';
  contentReasons?: string[];
}

export interface ProviderArtistSummary {
  sourceProvider: SourceProvider;
  externalProviderId: string;
  name: string;
  handle: string;
  profileImage: string;
  bio?: string;
  url: string;
  followerCount?: number;
  trackCount?: number;
  isVerified?: boolean;
}

/** Typed failure surfaced to the UI with an honest, actionable message. */
export type ProviderErrorKind =
  | 'not_configured'
  | 'network'
  | 'rate_limit'
  | 'quota'
  | 'auth'
  | 'provider'
  | 'empty';

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly provider: string;
  readonly status?: number;

  constructor(provider: string, kind: ProviderErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.kind = kind;
    this.status = status;
  }
}

export interface ProviderSearchParams {
  query: string;
  genre?: string;
  limit?: number;
  cursor?: string;
  /** YouTube search ordering — 'date' for latest-first discovery. */
  order?: 'date' | 'relevance';
  /** Inclusive publication-date bounds (YYYY-MM-DD) where the provider supports them. */
  dateFrom?: string;
  dateTo?: string;
}

export interface ProviderSearchResult {
  items: ProviderTrackCandidate[];
  nextCursor: string | null;
}

export interface ProviderPage {
  items: ProviderTrackCandidate[];
  /** Opaque cursor for provider-side pagination (bounded — never full scans). */
  nextCursor: string | null;
}

export interface ProviderTrendParams {
  genreSlug?: string;
  query?: string;
  limit?: number;
  order?: 'date' | 'relevance';
  dateFrom?: string;
  dateTo?: string;
}

export interface MusicProviderAdapter {
  readonly id: SourceProvider;
  readonly displayName: string;
  readonly status: ProviderConnectionState;
  readonly supportsNativeAudio: boolean;
  readonly supportsEmbedVideo: boolean;
  readonly requiresServerCredentials: boolean;
  readonly notes: string;
  search?(params: ProviderSearchParams): Promise<ProviderSearchResult>;
  getById?(externalId: string): Promise<ProviderTrackCandidate | null>;
  /** Trending / discover feed (bounded page). */
  trending?(params?: ProviderTrendParams): Promise<ProviderPage>;
  /** Genre- or query-targeted discovery (bounded page). */
  discover?(params: ProviderTrendParams): Promise<ProviderPage>;
  /** Artist search + profile (Audius users; YouTube channels where useful). */
  searchArtists?(query: string, limit?: number): Promise<ProviderArtistSummary[]>;
  getArtist?(externalId: string): Promise<ProviderArtistSummary | null>;
  getArtistTracks?(externalId: string, limit?: number): Promise<ProviderPage>;
}

/** Referrer-restricted browser key for YouTube Data API v3 (never committed). */
export function getYouTubeApiKey(): string {
  try {
    const meta = (import.meta as { env?: Record<string, string | undefined> }).env;
    const key = meta?.VITE_YOUTUBE_DATA_API_KEY;
    if (typeof key === 'string' && key.trim()) return key.trim();
  } catch {
    // import.meta.env unavailable (Node test runners) — fall through.
  }
  try {
    // Node-only fallback so the adapter is testable offline; inert in browsers.
    if (typeof process !== 'undefined' && process.env) {
      const key = process.env.VITE_YOUTUBE_DATA_API_KEY;
      if (typeof key === 'string' && key.trim()) return key.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

/** Audius read-only base URL (overridable for tests/self-hosted gateways). */
export function getAudiusBaseUrl(): string {
  try {
    const base = import.meta.env?.VITE_AUDIUS_API_BASE;
    return (typeof base === 'string' && base.trim() ? base.trim() : 'https://api.audius.co').replace(
      /\/$/,
      ''
    );
  } catch {
    return 'https://api.audius.co';
  }
}

/** Public app identifier sent with Audius read requests (no secret). */
export function getAudiusAppName(): string {
  try {
    const name = import.meta.env?.VITE_AUDIUS_APP_NAME;
    return typeof name === 'string' && name.trim() ? name.trim() : 'arph0nx';
  } catch {
    return 'arph0nx';
  }
}

export const PROVIDER_ADAPTER_REGISTRY: MusicProviderAdapter[] = [
  {
    id: SourceProvider.CREATOR_SUBMISSION,
    displayName: 'Creator Submissions',
    status: 'ready',
    supportsNativeAudio: false,
    supportsEmbedVideo: true,
    requiresServerCredentials: false,
    notes: 'Accepted into Firestore moderation queue as pending/unverified until reviewed.',
  },
  {
    id: SourceProvider.AUDIUS,
    displayName: 'Audius Open API',
    status: 'ready',
    supportsNativeAudio: true,
    supportsEmbedVideo: false,
    requiresServerCredentials: false,
    notes: 'Live read-only integration (search, trending, artists, official /stream endpoint). No API key required for read-only access; optional free keys raise rate limits at api.audius.co/plans. Nothing is downloaded or rehosted.',
  },
  {
    id: SourceProvider.YOUTUBE,
    displayName: 'YouTube Data API v3',
    status: getYouTubeApiKey() ? 'ready' : 'awaiting_credentials',
    supportsNativeAudio: false,
    supportsEmbedVideo: true,
    requiresServerCredentials: false,
    notes: getYouTubeApiKey()
      ? 'Configured via VITE_YOUTUBE_DATA_API_KEY (browser key restricted by HTTP referrers). Search + metadata only; playback uses the official embedded player with ads intact.'
      : 'Disconnected — set VITE_YOUTUBE_DATA_API_KEY (referrer-restricted browser key) in .env.local. See PROVIDER_SETUP.md. Embed-only playback; no audio extraction.',
  },
  {
    id: SourceProvider.SOUNDCLOUD,
    displayName: 'SoundCloud API',
    status: 'awaiting_credentials',
    supportsNativeAudio: true,
    supportsEmbedVideo: true,
    requiresServerCredentials: true,
    notes: 'Requires approved SoundCloud partner credentials and server-side proxy.',
  },
  {
    id: SourceProvider.ARPH0NX_ARCHIVE,
    displayName: 'arph0nx Archive',
    status: 'ready',
    supportsNativeAudio: false,
    supportsEmbedVideo: false,
    requiresServerCredentials: false,
    notes: 'Curated metadata foundation records maintained by ar0x.',
  },
];

export function isEligibleForNativePlayback(params: {
  playbackMode: PlaybackMode;
  rightsStatus: RightsStatus;
  creatorPermission: CreatorPermission;
}): boolean {
  if (params.playbackMode !== PlaybackMode.NATIVE_AUDIO) return false;
  const validRights =
    params.rightsStatus === RightsStatus.AUTHORIZED ||
    params.rightsStatus === RightsStatus.LICENSED ||
    params.rightsStatus === RightsStatus.CREATIVE_COMMONS;
  const validPermission =
    params.creatorPermission === CreatorPermission.GRANTED ||
    params.creatorPermission === CreatorPermission.NOT_REQUIRED;
  return validRights && validPermission;
}

/**
 * Local-only discovery ids are prefixed so the UI can tell provider results
 * apart from catalogue documents. They are NEVER written to Firestore — the
 * admin import flow mints its own catalogue ids.
 */
const DISCOVERY_PREFIXES = ['aud-', 'yt-'] as const;

export function isDiscoveryTrackId(id: string): boolean {
  return DISCOVERY_PREFIXES.some((p) => id.startsWith(p));
}

export function discoveryTrackId(provider: SourceProvider, externalId: string): string {
  const safe = externalId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const prefix = provider === SourceProvider.AUDIUS ? 'aud-' : 'yt-';
  return `${prefix}${safe}`;
}
