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
}

export interface ProviderSearchParams {
  query: string;
  genre?: string;
  limit?: number;
  cursor?: string;
}

export interface ProviderSearchResult {
  items: ProviderTrackCandidate[];
  nextCursor: string | null;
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
    status: 'planned',
    supportsNativeAudio: true,
    supportsEmbedVideo: false,
    requiresServerCredentials: false,
    notes: 'Adapter contract prepared. Native streaming requires licensed/CC verification per track.',
  },
  {
    id: SourceProvider.YOUTUBE,
    displayName: 'YouTube Data API v3',
    status: 'awaiting_credentials',
    supportsNativeAudio: false,
    supportsEmbedVideo: true,
    requiresServerCredentials: true,
    notes: 'Requires server-side YOUTUBE_DATA_API_KEY. Embed-only playback; no audio extraction.',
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
