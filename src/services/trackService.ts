/**
 * Music Track Catalog Service
 * Handles approved public reads, pagination, filtering, duplicate detection,
 * and pending user submissions (never self-approved).
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ContentType,
  CreatorPermission,
  ModerationStatus,
  MUSIC_EDIT_TYPES,
  PHONK_GENRE_SLUGS,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type PaginatedResult,
  type Track,
} from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { candidateToTrack } from '../providers/discovery';
import type { ProviderTrackCandidate } from '../providers/providerInterfaces';
import { sourceReferenceFor } from './duplicateDetection';
import { upsertArtist } from './artistService';
import {
  assertValidId,
  assertValidSlug,
  LIMITS,
  sanitizeHttpsUrl,
  sanitizeString,
  sanitizeStringArray,
  toSlug,
} from './validation';

const TRACKS_COL = 'tracks';

export interface TrackFilterOptions {
  primaryGenre?: string;
  genreSlug?: string;
  contentType?: ContentType;
  language?: string;
  /** Provider identity filter (server-side where the index exists, bounded client filter otherwise). */
  sourceProvider?: string;
  pageSize?: number;
  cursor?: unknown | null;
}

export async function listApprovedTracks(
  options: TrackFilterOptions = {}
): Promise<PaginatedResult<Track>> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 24, 1), 50);
  const constraints: QueryConstraint[] = [
    where('moderationStatus', '==', ModerationStatus.APPROVED),
    where('isMusicRelated', '==', true),
  ];

  if (options.primaryGenre) {
    constraints.push(where('primaryGenre', '==', assertValidSlug(options.primaryGenre, 'primaryGenre')));
  } else if (options.genreSlug) {
    constraints.push(where('genres', 'array-contains', assertValidSlug(options.genreSlug, 'genreSlug')));
  }

  if (options.contentType) {
    constraints.push(where('contentType', '==', options.contentType));
  }

  if (options.language) {
    constraints.push(where('language', '==', sanitizeString(options.language, 32)));
  }
  if (options.sourceProvider) {
    constraints.push(where('sourceProvider', '==', options.sourceProvider));
  }

  constraints.push(orderBy('createdAt', 'desc'));
  constraints.push(limit(pageSize));

  if (options.cursor) {
    constraints.push(startAfter(options.cursor as QueryDocumentSnapshot));
  }

  try {
    const q = query(collection(db, TRACKS_COL), ...constraints);
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Track);
    const lastCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      items,
      lastCursor,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (error) {
    // Graceful fallback when composite indexes are still deploying on a fresh project.
    try {
      const baseQ = query(
        collection(db, TRACKS_COL),
        where('moderationStatus', '==', ModerationStatus.APPROVED),
        where('isMusicRelated', '==', true),
        limit(50)
      );
      const snap = await getDocs(baseQ);
      let items = snap.docs.map((d) => d.data() as Track);
      if (options.primaryGenre) {
        items = items.filter((t) => t.primaryGenre === options.primaryGenre);
      }
      if (options.genreSlug) {
        items = items.filter((t) => t.genres.includes(options.genreSlug!));
      }
      if (options.contentType) {
        items = items.filter((t) => t.contentType === options.contentType);
      }
      if (options.language) {
        items = items.filter((t) => t.language.toLowerCase() === options.language!.toLowerCase());
      }
      if (options.sourceProvider) {
        items = items.filter((t) => t.sourceProvider === options.sourceProvider);
      }
      return {
        items: items.slice(0, pageSize),
        lastCursor: null,
        hasMore: false,
      };
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, TRACKS_COL);
    }
  }
}

export async function listPhonkUniverseTracks(pageSize = 24): Promise<Track[]> {
  const result = await listApprovedTracks({ pageSize: 50 });
  return result.items
    .filter(
      (t) =>
        PHONK_GENRE_SLUGS.includes(t.primaryGenre) ||
        t.genres.some((g) => PHONK_GENRE_SLUGS.includes(g))
    )
    .slice(0, pageSize);
}

export async function listMusicEdits(pageSize = 24): Promise<Track[]> {
  const result = await listApprovedTracks({ pageSize: 50 });
  return result.items
    .filter((t) => MUSIC_EDIT_TYPES.includes(t.contentType))
    .slice(0, pageSize);
}

export async function getTrackById(trackId: string): Promise<Track | null> {
  const safeId = assertValidId(trackId, 'trackId');
  const path = `${TRACKS_COL}/${safeId}`;
  try {
    const snap = await getDoc(doc(db, TRACKS_COL, safeId));
    return snap.exists() ? (snap.data() as Track) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Duplicate check by (sourceProvider, externalProviderId).
 * Admin-only full scan; returns true if already cataloged in approved items.
 */
export async function findDuplicateTrack(
  sourceProvider: SourceProvider,
  externalProviderId: string
): Promise<Track | null> {
  const safeExternalId = sanitizeString(externalProviderId, 200);
  if (!safeExternalId) return null;
  try {
    const q = query(
      collection(db, TRACKS_COL),
      where('moderationStatus', '==', ModerationStatus.APPROVED),
      where('isMusicRelated', '==', true),
      where('sourceProvider', '==', sourceProvider),
      where('externalProviderId', '==', safeExternalId),
      limit(1)
    );
    const snap = await getDocs(q);
    return snap.empty ? null : (snap.docs[0].data() as Track);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, TRACKS_COL);
  }
}

export async function searchApprovedTracks(searchTerm: string, genreFilter?: string): Promise<Track[]> {
  const needle = searchTerm.trim().toLowerCase();
  const result = await listApprovedTracks({
    genreSlug: genreFilter || undefined,
    pageSize: 50,
  });
  if (!needle) return result.items;
  return result.items.filter(
    (track) =>
      track.title.toLowerCase().includes(needle) ||
      track.artistName.toLowerCase().includes(needle) ||
      track.primaryGenre.toLowerCase().includes(needle) ||
      track.language.toLowerCase().includes(needle) ||
      track.tags.some((tag) => tag.toLowerCase().includes(needle))
  );
}

/**
 * User submission entrypoint.
 * Strictly forces pending moderation, unverified rights, unknown permission,
 * aiConfidence=0, and blocks native_audio playback mode (enforced in Firestore Rules).
 */
export async function submitTrackForReview(
  submittedByUid: string,
  input: {
    title: string;
    artistName: string;
    primaryGenre: string;
    language: string;
    contentType: ContentType;
    originalSourceUrl: string;
    externalProviderId?: string;
    sourceProvider?: SourceProvider;
    tags?: string[];
  }
): Promise<Track> {
  const safeUid = assertValidId(submittedByUid, 'submittedBy');
  const safeTitle = sanitizeString(input.title, LIMITS.TRACK_TITLE_MAX);
  const safeArtist = sanitizeString(input.artistName, LIMITS.ARTIST_NAME_MAX);
  const safeGenre = assertValidSlug(toSlug(input.primaryGenre), 'primaryGenre');
  const safeUrl = sanitizeHttpsUrl(input.originalSourceUrl, true);
  if (!safeTitle || !safeArtist) {
    throw new Error('Track title and artist name are required.');
  }

  const trackId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const safeProvider = input.sourceProvider ?? SourceProvider.CREATOR_SUBMISSION;
  const safeExternalId = sanitizeString(input.externalProviderId || trackId, 200);
  const now = serverTimestamp();

  const newTrack: Track = {
    id: trackId,
    title: safeTitle,
    artistId: `artist-${toSlug(safeArtist) || 'unknown'}`,
    artistName: safeArtist,
    albumId: '',
    artworkUrl: '',
    genres: [safeGenre],
    primaryGenre: safeGenre,
    subgenres: [],
    language: sanitizeString(input.language || 'Unknown', 32),
    tags: sanitizeStringArray(input.tags ?? [], LIMITS.TAGS_MAX, 48),
    contentType: input.contentType,
    sourceProvider: safeProvider,
    externalProviderId: safeExternalId,
    originalSourceUrl: safeUrl,
    attribution: `${safeArtist} via ${safeProvider}`,
    playbackMode: PlaybackMode.EXTERNAL_LINK,
    playbackReference: safeUrl,
    rightsStatus: RightsStatus.UNVERIFIED,
    creatorPermission: CreatorPermission.UNKNOWN,
    isMusicRelated: true,
    moderationStatus: ModerationStatus.PENDING,
    aiConfidence: 0,
    submittedBy: safeUid,
    createdAt: now,
    updatedAt: now,
    discoveredAt: now,
    lastVerifiedAt: now,
  };

  try {
    await setDoc(doc(db, TRACKS_COL, trackId), newTrack);
    return newTrack;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${TRACKS_COL}/${trackId}`);
  }
}

/**
 * Paginated catalogue search used by the Search view.
 *
 * - Equality filters (genre / content type / language) run server-side so the
 *   entire database is never fetched — results are bounded by `pageSize` and
 *   advanced with the returned cursor.
 * - Free-text matching (title, artist, subgenres, tags, language) runs against
 *   the current page. Full-text search engines require paid infrastructure,
 *   which the zero-budget policy prohibits, so text recall is bounded to the
 *   scanned pages (the UI surfaces how many entries were scanned).
 * - Falls back to a bounded scan when a composite index is still deploying.
 */
export interface TrackSearchOptions {
  query?: string;
  primaryGenre?: string;
  genreSlug?: string;
  contentType?: ContentType;
  language?: string;
  sourceProvider?: string;
  pageSize?: number;
  cursor?: unknown | null;
}

export interface TrackSearchResult extends PaginatedResult<Track> {
  /** True when the indexed query failed and a bounded scan was used instead. */
  boundedScan: boolean;
  /** How many entries this call scanned (server page size). */
  scannedCount: number;
}

function trackMatchesText(track: Track, needle: string): boolean {
  if (!needle) return true;
  return (
    track.title.toLowerCase().includes(needle) ||
    track.artistName.toLowerCase().includes(needle) ||
    track.primaryGenre.toLowerCase().includes(needle) ||
    track.genres.some((g) => g.toLowerCase().includes(needle)) ||
    track.subgenres.some((s) => s.toLowerCase().includes(needle)) ||
    track.language.toLowerCase().includes(needle) ||
    track.tags.some((tag) => tag.toLowerCase().includes(needle))
  );
}

export async function searchApprovedTracksPaged(
  options: TrackSearchOptions = {}
): Promise<TrackSearchResult> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 30, 1), 50);
  const needle = (options.query ?? '').trim().toLowerCase();
  const constraints: QueryConstraint[] = [
    where('moderationStatus', '==', ModerationStatus.APPROVED),
    where('isMusicRelated', '==', true),
  ];

  if (options.primaryGenre) {
    constraints.push(where('primaryGenre', '==', assertValidSlug(options.primaryGenre, 'primaryGenre')));
  } else if (options.genreSlug) {
    constraints.push(where('genres', 'array-contains', assertValidSlug(options.genreSlug, 'genreSlug')));
  }
  if (options.contentType) {
    constraints.push(where('contentType', '==', options.contentType));
  }
  if (options.language) {
    constraints.push(where('language', '==', sanitizeString(options.language, 32)));
  }
  if (options.sourceProvider) {
    constraints.push(where('sourceProvider', '==', options.sourceProvider));
  }

  constraints.push(orderBy('createdAt', 'desc'), limit(pageSize));
  if (options.cursor) {
    constraints.push(startAfter(options.cursor as QueryDocumentSnapshot));
  }

  try {
    const q = query(collection(db, TRACKS_COL), ...constraints);
    const snap = await getDocs(q);
    const page = snap.docs.map((d) => d.data() as Track).filter((t) => trackMatchesText(t, needle));
    return {
      items: page,
      lastCursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
      boundedScan: false,
      scannedCount: snap.docs.length,
    };
  } catch {
    // Bounded fallback (max 50 most recent approved entries) while indexes deploy.
    try {
      const baseQ = query(
        collection(db, TRACKS_COL),
        where('moderationStatus', '==', ModerationStatus.APPROVED),
        where('isMusicRelated', '==', true),
        limit(50)
      );
      const snap = await getDocs(baseQ);
      let items = snap.docs.map((d) => d.data() as Track);
      if (options.primaryGenre) items = items.filter((t) => t.primaryGenre === options.primaryGenre);
      if (options.genreSlug) items = items.filter((t) => t.genres.includes(options.genreSlug!));
      if (options.contentType) items = items.filter((t) => t.contentType === options.contentType);
      if (options.language) {
        items = items.filter((t) => t.language.toLowerCase() === options.language!.toLowerCase());
      }
      if (options.sourceProvider) {
        items = items.filter((t) => t.sourceProvider === options.sourceProvider);
      }
      items = items.filter((t) => trackMatchesText(t, needle));
      return {
        items: items.slice(0, pageSize),
        lastCursor: null,
        hasMore: false,
        boundedScan: true,
        scannedCount: snap.docs.length,
      };
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, TRACKS_COL);
    }
  }
}

/**
 * Pure builder for the pending import document — the shape MUST satisfy
 * firestore.rules `isValidTrack` (exact key allowlist) and always lands with
 * moderationStatus=pending so nothing auto-publishes. Unit-tested in
 * scripts/providerTests.ts.
 */
export function buildPendingImportDoc(
  adminUid: string,
  candidate: ProviderTrackCandidate,
  options: { primaryGenre?: string; language?: string; tags?: string[] } = {}
): Track {
  const local = candidateToTrack(candidate);
  const trackId = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = serverTimestamp();

  const pendingDoc: Track = {
    ...local,
    id: trackId,
    submittedBy: assertValidId(adminUid, 'submittedBy'),
    moderationStatus: ModerationStatus.PENDING,
    aiConfidence: 0,
    createdAt: now,
    updatedAt: now,
    discoveredAt: now,
    lastVerifiedAt: now,
  };

  if (options.primaryGenre) {
    const slug = assertValidSlug(options.primaryGenre, 'primaryGenre');
    pendingDoc.primaryGenre = slug;
    pendingDoc.genres = [slug, ...pendingDoc.genres.filter((g) => g !== slug)].slice(0, 8);
  }
  if (options.language) {
    pendingDoc.language = sanitizeString(options.language, 32);
  }
  if (options.tags && options.tags.length > 0) {
    pendingDoc.tags = sanitizeStringArray(
      [...pendingDoc.tags, ...options.tags],
      LIMITS.TAGS_MAX,
      32
    );
  }

  return pendingDoc;
}

/**
 * Admin-only import of a provider discovery result as a PENDING catalogue
 * entry (Milestone 2). The document is created with full server timestamps
 * under the admin RBAC branch of firestore.rules, then flows through the
 * existing approve/reject path — discovery results never become public
 * catalogue entries automatically.
 */
export async function importDiscoveredTrack(
  adminUid: string,
  candidate: ProviderTrackCandidate,
  options: { primaryGenre?: string; language?: string; tags?: string[] } = {}
): Promise<Track> {
  const safeUid = assertValidId(adminUid, 'submittedBy');

  // Duplicate guard on the (sourceProvider, externalProviderId) index.
  const existing = await findDuplicateTrack(candidate.sourceProvider, candidate.externalProviderId);
  if (existing) {
    throw new Error(`"${candidate.title}" is already in the catalogue (id: ${existing.id}).`);
  }

  // Steps 6–7: admin assigns genre/language/tags, then the pending document
  // is written (all overrides are applied inside buildPendingImportDoc).
  const pendingDoc = buildPendingImportDoc(safeUid, candidate, options);

  try {
    await setDoc(doc(db, TRACKS_COL, pendingDoc.id), pendingDoc);
    // Best-effort: maintain provider-specific source references on the artist.
    await ensureArtistSourceReference(
      pendingDoc.artistId,
      pendingDoc.artistName,
      candidate.sourceProvider,
      candidate.externalProviderId
    );
    return pendingDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${TRACKS_COL}/${pendingDoc.id}`);
  }
}

/**
 * Append a provider source reference to the artist registry (create the
 * artist when missing). Best-effort — never fails an import; preserves all
 * existing artist fields (never overwrites an existing document wholesale).
 */
export async function ensureArtistSourceReference(
  artistId: string,
  artistName: string,
  provider: SourceProvider,
  externalProviderId: string
): Promise<void> {
  const ref = sourceReferenceFor(provider, externalProviderId);
  try {
    const snap = await getDoc(doc(db, 'artists', artistId));
    if (snap.exists()) {
      const data = snap.data() as { sourceReferences?: string[] };
      const refs = Array.isArray(data.sourceReferences) ? data.sourceReferences : [];
      if (refs.includes(ref) || refs.length >= 10) return;
      await updateDoc(doc(db, 'artists', artistId), {
        sourceReferences: [...refs, ref],
        updatedAt: serverTimestamp(),
      });
    } else {
      await upsertArtist({
        id: artistId,
        name: artistName,
        bio: '',
        sourceReferences: [ref],
      });
    }
  } catch {
    // Best-effort — artist bookkeeping must never block a catalogue import.
  }
}

/** Admin: pending creator submissions awaiting moderation (never self-approved). */
export async function listPendingTracks(maxItems = 30): Promise<Track[]> {
  const safeLimit = Math.min(Math.max(maxItems, 1), 50);
  try {
    const q = query(
      collection(db, TRACKS_COL),
      where('moderationStatus', '==', ModerationStatus.PENDING),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Track);
  } catch {
    try {
      // Single-field fallback when the (moderationStatus, createdAt) index is deploying.
      const fallbackQ = query(
        collection(db, TRACKS_COL),
        where('moderationStatus', '==', ModerationStatus.PENDING),
        limit(safeLimit)
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs.map((d) => d.data() as Track);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, TRACKS_COL);
    }
  }
}

export async function adminUpdateTrackModeration(
  trackId: string,
  moderationStatus: ModerationStatus,
  rightsStatus: RightsStatus
): Promise<void> {
  const safeId = assertValidId(trackId, 'trackId');
  try {
    await updateDoc(doc(db, TRACKS_COL, safeId), {
      moderationStatus,
      rightsStatus,
      updatedAt: serverTimestamp(),
      lastVerifiedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${TRACKS_COL}/${safeId}`);
  }
}

export async function adminDeleteTrack(trackId: string): Promise<void> {
  const safeId = assertValidId(trackId, 'trackId');
  try {
    await deleteDoc(doc(db, TRACKS_COL, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${TRACKS_COL}/${safeId}`);
  }
}

// ---------------------------------------------------------------------------
// Milestone 3 — catalogue management
// ---------------------------------------------------------------------------

export interface CatalogueMetadataPatch {
  title?: string;
  artistName?: string;
  genres?: string[];
  primaryGenre?: string;
  language?: string;
  tags?: string[];
  subgenres?: string[];
  contentType?: ContentType;
  /** Artwork reference (HTTPS or empty to clear) — admin catalogue edits. */
  artworkUrl?: string;
}

/**
 * Pure patch builder for admin metadata edits — every field is sanitized and
 * slug-normalized so the merged document always satisfies firestore.rules
 * `isValidTrack`. Unit-tested in scripts/providerTests.ts.
 */
export function buildMetadataPatch(input: CatalogueMetadataPatch): Partial<Track> {
  const patch: Partial<Track> = {};

  if (input.title !== undefined) patch.title = sanitizeString(input.title, 200);
  if (input.artistName !== undefined) patch.artistName = sanitizeString(input.artistName, 120);
  if (input.language !== undefined) patch.language = sanitizeString(input.language, 32);
  if (input.artworkUrl !== undefined) {
    const url = input.artworkUrl.trim();
    patch.artworkUrl = url ? sanitizeHttpsUrl(url, false) : '';
  }

  if (input.primaryGenre !== undefined) {
    patch.primaryGenre = assertValidSlug(input.primaryGenre, 'primaryGenre');
  }
  if (input.genres !== undefined) {
    const genres = sanitizeStringArray(input.genres, 8, 64)
      .map((g) => g.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''))
      .filter((g) => g.length > 0);
    patch.genres = [...new Set(genres)].slice(0, 8);
  }
  if (input.subgenres !== undefined) {
    patch.subgenres = sanitizeStringArray(input.subgenres, 8, 64);
  }
  if (input.tags !== undefined) {
    patch.tags = sanitizeStringArray(input.tags, LIMITS.TAGS_MAX, 32);
  }
  if (input.contentType !== undefined) {
    patch.contentType = input.contentType;
  }

  // Consistency: primaryGenre leads the genres list (rules only check shapes,
  // but the app's filtering relies on both staying in sync).
  if (patch.primaryGenre && patch.genres) {
    patch.genres = [
      patch.primaryGenre,
      ...patch.genres.filter((g) => g !== patch.primaryGenre),
    ].slice(0, 8);
  }

  return patch;
}

/**
 * Admin metadata edit (title/artist/genre/language/tags/content type).
 * Permission is enforced server-side: firestore.rules track update requires
 * isAdmin() + a fully valid track + unchanged id/submittedBy/createdAt/
 * discoveredAt + updatedAt == request.time.
 */
export async function adminUpdateTrackMetadata(
  trackId: string,
  input: CatalogueMetadataPatch
): Promise<void> {
  const safeId = assertValidId(trackId, 'trackId');
  const patch = buildMetadataPatch(input);
  if (Object.keys(patch).length === 0) return;
  try {
    await updateDoc(doc(db, TRACKS_COL, safeId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${TRACKS_COL}/${safeId}`);
  }
}

/** List tracks by moderation status (bounded; existing composite index). */
export async function listTracksByModeration(
  status: ModerationStatus,
  maxItems = 30
): Promise<Track[]> {
  const safeLimit = Math.min(Math.max(maxItems, 1), 50);
  try {
    const q = query(
      collection(db, TRACKS_COL),
      where('moderationStatus', '==', status),
      where('isMusicRelated', '==', true),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Track);
  } catch {
    // Fallback while composite indexes deploy: single-field query, no order.
    try {
      const q = query(
        collection(db, TRACKS_COL),
        where('moderationStatus', '==', status),
        limit(safeLimit)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as Track)
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, TRACKS_COL);
      return [];
    }
  }
}

// ---------------------------------------------------------------------------
// Playback reference verification (admin-triggered, bounded)
// ---------------------------------------------------------------------------

export interface PlaybackVerification {
  status: 'verified' | 'format_only' | 'broken' | 'unsupported';
  detail: string;
  checkedAt: string;
}

function extractYouTubeId(track: Track): string | null {
  const haystack = `${track.originalSourceUrl} ${track.playbackReference}`;
  const match = haystack.match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9_-]{11}$/.test(track.playbackReference.trim())) {
    return track.playbackReference.trim();
  }
  return null;
}

/**
 * Verify a track's playback reference against its provider where possible.
 * Bounded, admin-triggered, zero background work:
 *  - provider-backed ids → live provider metadata lookup (Audius / YouTube)
 *  - otherwise → honest format-level validation only.
 */
export async function verifyPlaybackReference(track: Track): Promise<PlaybackVerification> {
  const now = new Date().toISOString();
  const base = { checkedAt: now };

  if (track.playbackMode === PlaybackMode.UNAVAILABLE) {
    return { ...base, status: 'unsupported', detail: 'Track is marked unavailable by design.' };
  }

  if (track.playbackMode === PlaybackMode.EXTERNAL_LINK) {
    try {
      const url = new URL(track.originalSourceUrl);
      if (url.protocol === 'https:') {
        return {
          ...base,
          status: 'format_only',
          detail: 'External source URL is well-formed (https). Open it manually to confirm it still resolves — browser CORS prevents an automatic check.',
        };
      }
    } catch {
      // fall through to broken
    }
    return { ...base, status: 'broken', detail: 'Original source URL is not a valid https URL.' };
  }

  if (track.playbackMode === PlaybackMode.EMBED_VIDEO) {
    const videoId = extractYouTubeId(track);
    if (!videoId) {
      return { ...base, status: 'broken', detail: 'No valid YouTube video id in the embed reference.' };
    }
    try {
      const { youtubeProvider } = await import('../providers/youtube/YouTubeProvider');
      const candidate = await youtubeProvider.getById(videoId);
      if (!candidate) {
        return { ...base, status: 'broken', detail: 'YouTube reports this video as missing or unavailable.' };
      }
      return {
        ...base,
        status: 'verified',
        detail: `YouTube video exists — "${candidate.title}" (embed playback).`,
      };
    } catch (err) {
      const kind = err instanceof Error && err.message.includes('key not configured') ? 'no key' : 'network/API';
      return {
        ...base,
        status: 'format_only',
        detail: `Video id format is valid; live verification unavailable (${kind}). Set VITE_YOUTUBE_DATA_API_KEY and retry.`,
      };
    }
  }

  // native_audio
  const ref = track.playbackReference;
  if (!ref) {
    return { ...base, status: 'broken', detail: 'Native playback reference is empty.' };
  }
  const isLocalAsset = ref.startsWith('/');
  if (!isLocalAsset) {
    try {
      const url = new URL(ref);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { ...base, status: 'broken', detail: 'Native reference is not an http(s) URL.' };
      }
    } catch {
      return { ...base, status: 'broken', detail: 'Native reference is not a valid URL.' };
    }
  }

  if (track.sourceProvider === SourceProvider.AUDIUS && track.externalProviderId) {
    try {
      const { audiusProvider } = await import('../providers/audius/AudiusProvider');
      const candidate = await audiusProvider.getById(track.externalProviderId);
      if (!candidate) {
        return { ...base, status: 'broken', detail: 'Audius no longer returns this track.' };
      }
      const streamable = candidate.playbackMode === PlaybackMode.NATIVE_AUDIO;
      return {
        ...base,
        status: streamable ? 'verified' : 'broken',
        detail: streamable
          ? 'Audius track exists and is streamable through the official endpoint.'
          : 'Audius track exists but is no longer streamable (rights/availability changed).',
      };
    } catch {
      return {
        ...base,
        status: 'format_only',
        detail: 'Reference format is valid; Audius could not be reached for a live check.',
      };
    }
  }

  if (isLocalAsset) {
    return { ...base, status: 'format_only', detail: 'Project-owned asset path (root-relative) — served by this app.' };
  }

  return {
    ...base,
    status: 'format_only',
    detail: 'https URL is well-formed. Live reachability cannot be checked from the browser (CORS) without a provider API.',
  };
}
