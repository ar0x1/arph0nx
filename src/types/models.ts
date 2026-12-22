/**
 * arph0nx Core Domain Models & Enums
 * Synchronized verbatim with /firebase-blueprint.json and /firestore.rules
 */

export enum AccountStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  DEACTIVATED = 'deactivated',
}

export enum ContentType {
  AUDIO_TRACK = 'audio_track',
  OFFICIAL_MUSIC_VIDEO = 'official_music_video',
  MUSIC_VISUALIZER = 'music_visualizer',
  MUSIC_EDIT = 'music_edit',
  ANIME_EDIT = 'anime_edit',
  AUTOMOTIVE_DRIFT_EDIT = 'automotive_drift_edit',
  CINEMATIC_MUSIC_EDIT = 'cinematic_music_edit',
}

export enum SourceProvider {
  AUDIUS = 'audius',
  YOUTUBE = 'youtube',
  SOUNDCLOUD = 'soundcloud',
  CREATOR_SUBMISSION = 'creator_submission',
  ARPH0NX_ARCHIVE = 'arph0nx_archive',
  OTHER_AUTHORIZED = 'other_authorized',
}

export enum PlaybackMode {
  NATIVE_AUDIO = 'native_audio',
  EMBED_VIDEO = 'embed_video',
  EXTERNAL_LINK = 'external_link',
  UNAVAILABLE = 'unavailable',
}

export enum RightsStatus {
  AUTHORIZED = 'authorized',
  LICENSED = 'licensed',
  CREATIVE_COMMONS = 'creative_commons',
  EMBED_ONLY = 'embed_only',
  UNVERIFIED = 'unverified',
  RESTRICTED = 'restricted',
}

export enum CreatorPermission {
  GRANTED = 'granted',
  PENDING = 'pending',
  DENIED = 'denied',
  NOT_REQUIRED = 'not_required',
  UNKNOWN = 'unknown',
}

export enum ModerationStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  FLAGGED = 'flagged',
  ARCHIVED = 'archived',
}

export enum PlaylistVisibility {
  PUBLIC = 'public',
  PRIVATE = 'private',
  UNLISTED = 'unlisted',
}

export enum ReportCategory {
  NON_MUSIC = 'non_music',
  COPYRIGHT = 'copyright',
  BROKEN_LINK = 'broken_link',
  WRONG_GENRE = 'wrong_genre',
  DUPLICATE = 'duplicate',
  UNAUTHORIZED_MEDIA = 'unauthorized_media',
  SPAM = 'spam',
  OTHER = 'other',
}

/** Human labels for every report category (moderation UI + docs). */
export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  [ReportCategory.NON_MUSIC]: 'Non-music content',
  [ReportCategory.COPYRIGHT]: 'Copyright / ownership concern',
  [ReportCategory.BROKEN_LINK]: 'Broken playback',
  [ReportCategory.WRONG_GENRE]: 'Incorrect metadata',
  [ReportCategory.DUPLICATE]: 'Duplicate track',
  [ReportCategory.UNAUTHORIZED_MEDIA]: 'Unauthorized media',
  [ReportCategory.SPAM]: 'Spam',
  [ReportCategory.OTHER]: 'Other content problem',
};

/** Order used by the report-filing dialog (music-only priority first). */
export const REPORT_CATEGORY_ORDER: ReportCategory[] = [
  ReportCategory.WRONG_GENRE,
  ReportCategory.BROKEN_LINK,
  ReportCategory.DUPLICATE,
  ReportCategory.NON_MUSIC,
  ReportCategory.COPYRIGHT,
  ReportCategory.UNAUTHORIZED_MEDIA,
  ReportCategory.SPAM,
  ReportCategory.OTHER,
];

export enum ReportStatus {
  OPEN = 'open',
  REVIEWING = 'reviewing',
  RESOLVED = 'resolved',
  DISMISSED = 'dismissed',
}

export type FirestoreTimestampLike = unknown;

export interface UserProfile {
  userId: string;
  displayName: string;
  profileImage: string;
  preferredGenres: string[];
  preferredLanguages: string[];
  accountCreatedAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
  accountStatus: AccountStatus;
}

export interface UserPrivateInfo {
  userId: string;
  email: string;
  emailVerified: boolean;
  accountCreatedAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface Track {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  albumId: string;
  artworkUrl: string;
  durationSec?: number;
  genres: string[];
  primaryGenre: string;
  subgenres: string[];
  language: string;
  tags: string[];
  contentType: ContentType;
  sourceProvider: SourceProvider;
  externalProviderId: string;
  originalSourceUrl: string;
  attribution?: string;
  playbackMode: PlaybackMode;
  playbackReference: string;
  rightsStatus: RightsStatus;
  creatorPermission: CreatorPermission;
  isMusicRelated: boolean;
  moderationStatus: ModerationStatus;
  aiConfidence: number;
  submittedBy: string;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
  discoveredAt: FirestoreTimestampLike;
  lastVerifiedAt: FirestoreTimestampLike;
}

export interface Artist {
  id: string;
  name: string;
  slug: string;
  bio: string;
  profileImage: string;
  primaryGenres: string[];
  trackIds: string[];
  sourceReferences: string[];
  isVerified: boolean;
  isActive: boolean;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  artworkUrl: string;
  releaseYear: number;
  primaryGenre: string;
  trackIds: string[];
  sourceProvider: string;
  isActive: boolean;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface Genre {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentGenre: string;
  categoryImage: string;
  isFeatured: boolean;
  isActive: boolean;
  sortOrder?: number;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface Playlist {
  playlistId: string;
  userId: string;
  title: string;
  description: string;
  artworkUrl: string;
  trackIds: string[];
  visibility: PlaylistVisibility;
  /**
   * Admin-only curated flag (Milestone 6). Owners cannot set this field —
   * firestore.rules keeps it out of the owner update allow-list; only the
   * admin branch of the playlist update rule may write it.
   */
  isFeatured?: boolean;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

/** Immutable admin audit record (/adminLogs — append-only, admin create only). */
export interface AdminAuditEntry {
  id: string;
  actorId: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  /** Optional structured context (added Milestone 6 — see firestore.rules). */
  reason?: string;
  changeSummary?: string;
  createdAt: FirestoreTimestampLike;
}

export interface Favorite {
  id: string;
  userId: string;
  trackId: string;
  title?: string;
  artistName?: string;
  primaryGenre?: string;
  artworkUrl?: string;
  createdAt: FirestoreTimestampLike;
}

export interface ListeningHistoryEntry {
  id: string;
  userId: string;
  trackId: string;
  title?: string;
  artistName?: string;
  primaryGenre?: string;
  sourceProvider?: string;
  progressSec: number;
  completed: boolean;
  playedAt: FirestoreTimestampLike;
}

export interface ProviderConfigRecord {
  id: string;
  name: string;
  status: 'connected' | 'configured_unverified' | 'planned' | 'disabled';
  supportsNativeAudio: boolean;
  supportsEmbed: boolean;
  requiresCredentials: boolean;
  attributionRequired: boolean;
  updatedAt: FirestoreTimestampLike;
}

export interface ModerationQueueItem {
  id: string;
  trackId: string;
  reason: string;
  aiConfidence: number;
  suggestedGenre?: string;
  status: 'pending' | 'in_review' | 'approved' | 'rejected';
  reviewerId?: string;
  notes?: string;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface ContentReport {
  id: string;
  reporterId: string;
  trackId: string;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  /** Admin-documented resolution (written when a report is resolved/dismissed). */
  resolution?: string;
  createdAt: FirestoreTimestampLike;
  updatedAt: FirestoreTimestampLike;
}

export interface PaginatedResult<T> {
  items: T[];
  lastCursor: unknown | null;
  hasMore: boolean;
}

export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  [ContentType.AUDIO_TRACK]: 'Audio Track',
  [ContentType.OFFICIAL_MUSIC_VIDEO]: 'Official Music Video',
  [ContentType.MUSIC_VISUALIZER]: 'Music Visualizer',
  [ContentType.MUSIC_EDIT]: 'Music Edit',
  [ContentType.ANIME_EDIT]: 'Anime Edit',
  [ContentType.AUTOMOTIVE_DRIFT_EDIT]: 'Automotive / Drift Edit',
  [ContentType.CINEMATIC_MUSIC_EDIT]: 'Cinematic Music Edit',
};

export const MUSIC_EDIT_TYPES: ContentType[] = [
  ContentType.MUSIC_EDIT,
  ContentType.ANIME_EDIT,
  ContentType.AUTOMOTIVE_DRIFT_EDIT,
  ContentType.CINEMATIC_MUSIC_EDIT,
];

export const PHONK_GENRE_SLUGS = [
  'phonk',
  'drift-phonk',
  'brazilian-phonk',
  'memphis-phonk',
];
