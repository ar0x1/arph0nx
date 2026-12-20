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
  options: { primaryGenre?: string } = {}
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
  options: { primaryGenre?: string } = {}
): Promise<Track> {
  const safeUid = assertValidId(adminUid, 'submittedBy');

  // Duplicate guard on the (sourceProvider, externalProviderId) index.
  const existing = await findDuplicateTrack(candidate.sourceProvider, candidate.externalProviderId);
  if (existing) {
    throw new Error(`"${candidate.title}" is already in the catalogue (id: ${existing.id}).`);
  }

  const pendingDoc = buildPendingImportDoc(safeUid, candidate, options);

  try {
    await setDoc(doc(db, TRACKS_COL, pendingDoc.id), pendingDoc);
    return pendingDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${TRACKS_COL}/${pendingDoc.id}`);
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
