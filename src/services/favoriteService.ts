/**
 * Scalable Favorites Service
 * Uses subcollection /users/{userId}/favorites/{trackId} to avoid document growth caps.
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
} from 'firebase/firestore';
import type { Favorite, Track } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { assertValidId, sanitizeHttpsUrl, sanitizeString } from './validation';

function favoritesCollection(userId: string) {
  return collection(db, 'users', userId, 'favorites');
}

export async function listFavorites(userId: string, maxItems = 100): Promise<Favorite[]> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `users/${safeUid}/favorites`;
  try {
    const q = query(
      favoritesCollection(safeUid),
      orderBy('createdAt', 'desc'),
      limit(Math.min(maxItems, 200))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Favorite);
  } catch (error) {
    try {
      const fallbackQ = query(favoritesCollection(safeUid), limit(Math.min(maxItems, 200)));
      const snap = await getDocs(fallbackQ);
      return snap.docs.map((d) => d.data() as Favorite);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function isTrackFavorited(userId: string, trackId: string): Promise<boolean> {
  const safeUid = assertValidId(userId, 'userId');
  const safeTrackId = assertValidId(trackId, 'trackId');
  const path = `users/${safeUid}/favorites/${safeTrackId}`;
  try {
    const snap = await getDoc(doc(db, 'users', safeUid, 'favorites', safeTrackId));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function addFavorite(userId: string, track: Pick<Track, 'id' | 'title' | 'artistName' | 'primaryGenre' | 'artworkUrl'>): Promise<Favorite> {
  const safeUid = assertValidId(userId, 'userId');
  const safeTrackId = assertValidId(track.id, 'trackId');
  const path = `users/${safeUid}/favorites/${safeTrackId}`;

  const favorite: Favorite = {
    id: safeTrackId,
    userId: safeUid,
    trackId: safeTrackId,
    title: sanitizeString(track.title, 200),
    artistName: sanitizeString(track.artistName, 120),
    primaryGenre: sanitizeString(track.primaryGenre, 64),
    artworkUrl: track.artworkUrl ? sanitizeHttpsUrl(track.artworkUrl, false) : '',
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', safeUid, 'favorites', safeTrackId), favorite);
    return favorite;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeFavorite(userId: string, trackId: string): Promise<void> {
  const safeUid = assertValidId(userId, 'userId');
  const safeTrackId = assertValidId(trackId, 'trackId');
  const path = `users/${safeUid}/favorites/${safeTrackId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'favorites', safeTrackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
