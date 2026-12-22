/**
 * Playlists Service
 * Supports owner CRUD, public playlist browsing, and bounded trackIds (max 100).
 */

import {
  arrayRemove,
  arrayUnion,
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
  updateDoc,
  where,
} from 'firebase/firestore';
import { PlaylistVisibility, type Playlist } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  assertValidId,
  LIMITS,
  sanitizeHttpsUrl,
  sanitizeString,
  sanitizeStringArray,
} from './validation';

const PLAYLISTS_COL = 'playlists';

export async function listUserPlaylists(userId: string, maxItems = 30): Promise<Playlist[]> {
  const safeUid = assertValidId(userId, 'userId');
  try {
    const q = query(
      collection(db, PLAYLISTS_COL),
      where('userId', '==', safeUid),
      orderBy('updatedAt', 'desc'),
      limit(Math.min(maxItems, 50))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Playlist);
  } catch (error) {
    try {
      const fallbackQ = query(
        collection(db, PLAYLISTS_COL),
        where('userId', '==', safeUid),
        limit(Math.min(maxItems, 50))
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs.map((d) => d.data() as Playlist);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, PLAYLISTS_COL);
    }
  }
}

export async function listPublicPlaylists(maxItems = 20): Promise<Playlist[]> {
  try {
    const q = query(
      collection(db, PLAYLISTS_COL),
      where('visibility', '==', PlaylistVisibility.PUBLIC),
      limit(Math.min(maxItems, 50))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Playlist);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, PLAYLISTS_COL);
  }
}

export async function createPlaylist(
  userId: string,
  input: {
    title: string;
    description?: string;
    artworkUrl?: string;
    visibility?: PlaylistVisibility;
    trackIds?: string[];
  }
): Promise<Playlist> {
  const safeUid = assertValidId(userId, 'userId');
  const safeTitle = sanitizeString(input.title, LIMITS.PLAYLIST_TITLE_MAX);
  if (!safeTitle) throw new Error('Playlist title is required.');

  const playlistId = `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = serverTimestamp();

  const playlist: Playlist = {
    playlistId,
    userId: safeUid,
    title: safeTitle,
    description: sanitizeString(input.description ?? '', LIMITS.PLAYLIST_DESC_MAX),
    artworkUrl: input.artworkUrl ? sanitizeHttpsUrl(input.artworkUrl, false) : '',
    trackIds: sanitizeStringArray(input.trackIds ?? [], LIMITS.PLAYLIST_TRACKS_MAX, LIMITS.ID_MAX),
    visibility: input.visibility ?? PlaylistVisibility.PRIVATE,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, PLAYLISTS_COL, playlistId), playlist);
    return playlist;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${PLAYLISTS_COL}/${playlistId}`);
  }
}

export async function updatePlaylistMetadata(
  playlistId: string,
  updates: {
    title?: string;
    description?: string;
    visibility?: PlaylistVisibility;
    artworkUrl?: string;
  }
): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.title !== undefined) {
    const clean = sanitizeString(updates.title, LIMITS.PLAYLIST_TITLE_MAX);
    if (!clean) throw new Error('Playlist title cannot be empty.');
    payload.title = clean;
  }
  if (updates.description !== undefined) {
    payload.description = sanitizeString(updates.description, LIMITS.PLAYLIST_DESC_MAX);
  }
  if (updates.visibility !== undefined) {
    payload.visibility = updates.visibility;
  }
  if (updates.artworkUrl !== undefined) {
    payload.artworkUrl = sanitizeHttpsUrl(updates.artworkUrl, false);
  }

  try {
    await updateDoc(doc(db, PLAYLISTS_COL, safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

export async function addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
  const safePlaylistId = assertValidId(playlistId, 'playlistId');
  const safeTrackId = assertValidId(trackId, 'trackId');
  const ref = doc(db, PLAYLISTS_COL, safePlaylistId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Playlist not found.');
    const data = snap.data() as Playlist;
    if (data.trackIds.includes(safeTrackId)) return;
    if (data.trackIds.length >= LIMITS.PLAYLIST_TRACKS_MAX) {
      throw new Error(`Playlists are capped at ${LIMITS.PLAYLIST_TRACKS_MAX} tracks.`);
    }
    await updateDoc(ref, {
      trackIds: arrayUnion(safeTrackId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safePlaylistId}`);
  }
}

export async function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  const safePlaylistId = assertValidId(playlistId, 'playlistId');
  const safeTrackId = assertValidId(trackId, 'trackId');
  try {
    await updateDoc(doc(db, PLAYLISTS_COL, safePlaylistId), {
      trackIds: arrayRemove(safeTrackId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safePlaylistId}`);
  }
}

/**
 * Persist a new track order for a playlist. Uses the existing `trackIds`
 * field only — no schema or security-rules change. The caller re-resolves
 * track documents from the local catalogue afterwards.
 */
export async function reorderPlaylistTracks(playlistId: string, trackIds: string[]): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  const clean = sanitizeStringArray(trackIds, LIMITS.PLAYLIST_TRACKS_MAX, LIMITS.ID_MAX);
  const unique = [...new Set(clean)];
  if (unique.length !== clean.length) {
    throw new Error('Playlist order contains duplicate track ids.');
  }
  try {
    const ref = doc(db, PLAYLISTS_COL, safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Playlist not found.');
    // Ownership is enforced by Firestore security rules — a non-owner write
    // fails server-side; no client-side bypass exists or is attempted.
    await updateDoc(ref, {
      trackIds: unique,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  try {
    await deleteDoc(doc(db, PLAYLISTS_COL, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

// ---------------------------------------------------------------------------
// Milestone 6 — administrative playlist controls (admin RBAC via firestore.rules)
// ---------------------------------------------------------------------------

/**
 * Set/clear the admin-only `isFeatured` flag. Requires the Milestone-6 rules
 * update (isValidPlaylist allows the optional boolean; owner updates still
 * cannot touch it). Surfaces an honest error if deployed rules predate it.
 */
export async function adminSetPlaylistFeatured(
  playlistId: string,
  featured: boolean
): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  try {
    await updateDoc(doc(db, PLAYLISTS_COL, safeId), {
      isFeatured: featured,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

/**
 * Edit an official/public playlist as an admin (title, description,
 * artwork, track order). Full-document update — rules validate the shape.
 */
export async function adminUpdatePlaylist(
  playlistId: string,
  patch: { title?: string; description?: string; artworkUrl?: string; trackIds?: string[] }
): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) updates.title = sanitizeString(patch.title, 120);
  if (patch.description !== undefined) updates.description = sanitizeString(patch.description, 500);
  if (patch.artworkUrl !== undefined) updates.artworkUrl = sanitizeHttpsUrl(patch.artworkUrl, false);
  if (patch.trackIds !== undefined) updates.trackIds = sanitizeStringArray(patch.trackIds, 100, 128);
  try {
    await updateDoc(doc(db, PLAYLISTS_COL, safeId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

/**
 * Archive a playlist by revoking public visibility (data preserved).
 * Moderation reason is required by adminPolicy before this is called.
 */
export async function adminArchivePlaylist(playlistId: string): Promise<void> {
  const safeId = assertValidId(playlistId, 'playlistId');
  try {
    await updateDoc(doc(db, PLAYLISTS_COL, safeId), {
      visibility: PlaylistVisibility.PRIVATE,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PLAYLISTS_COL}/${safeId}`);
  }
}

/** All playlists visible to an admin, newest first (bounded). */
export async function adminListPlaylists(maxItems = 30): Promise<Playlist[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  try {
    const snap = await getDocs(
      query(collection(db, PLAYLISTS_COL), orderBy('createdAt', 'desc'), limit(n))
    );
    return snap.docs.map((d) => d.data() as Playlist);
  } catch {
    // Fallback without ordering (index still deploying).
    try {
      const snap = await getDocs(query(collection(db, PLAYLISTS_COL), limit(n)));
      return snap.docs.map((d) => d.data() as Playlist);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, PLAYLISTS_COL);
    }
  }
}
