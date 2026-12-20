/**
 * Scalable Listening History Service
 * Uses subcollection /users/{userId}/listeningHistory/{entryId}.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { ListeningHistoryEntry, Track } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { assertValidId, sanitizeString } from './validation';

function historyCollection(userId: string) {
  return collection(db, 'users', userId, 'listeningHistory');
}

export async function listListeningHistory(
  userId: string,
  maxItems = 30
): Promise<ListeningHistoryEntry[]> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `users/${safeUid}/listeningHistory`;
  try {
    const q = query(
      historyCollection(safeUid),
      orderBy('playedAt', 'desc'),
      limit(Math.min(maxItems, 100))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ListeningHistoryEntry);
  } catch (error) {
    try {
      const fallbackQ = query(historyCollection(safeUid), limit(Math.min(maxItems, 100)));
      const snap = await getDocs(fallbackQ);
      return snap.docs.map((d) => d.data() as ListeningHistoryEntry);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function recordListeningEvent(
  userId: string,
  track: Pick<Track, 'id' | 'title' | 'artistName' | 'primaryGenre' | 'sourceProvider'>,
  progressSec = 0,
  completed = false
): Promise<ListeningHistoryEntry> {
  const safeUid = assertValidId(userId, 'userId');
  const safeTrackId = assertValidId(track.id, 'trackId');
  const entryId = `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `users/${safeUid}/listeningHistory/${entryId}`;

  const entry: ListeningHistoryEntry = {
    id: entryId,
    userId: safeUid,
    trackId: safeTrackId,
    title: sanitizeString(track.title, 200),
    artistName: sanitizeString(track.artistName, 120),
    primaryGenre: sanitizeString(track.primaryGenre, 64),
    sourceProvider: sanitizeString(track.sourceProvider, 64),
    progressSec: Math.max(0, Math.min(Math.round(progressSec), 86400)),
    completed: Boolean(completed),
    playedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', safeUid, 'listeningHistory', entryId), entry);
    return entry;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateListeningProgress(
  userId: string,
  entryId: string,
  progressSec: number,
  completed: boolean
): Promise<void> {
  const safeUid = assertValidId(userId, 'userId');
  const safeEntryId = assertValidId(entryId, 'entryId');
  const path = `users/${safeUid}/listeningHistory/${safeEntryId}`;
  try {
    await updateDoc(doc(db, 'users', safeUid, 'listeningHistory', safeEntryId), {
      progressSec: Math.max(0, Math.min(Math.round(progressSec), 86400)),
      completed: Boolean(completed),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Clear the entire listening history (bounded to the most recent 100
 * entries per pass — the same cap as listListeningHistory).
 */
export async function clearListeningHistory(userId: string): Promise<number> {
  const safeUid = assertValidId(userId, 'userId');
  try {
    const snap = await getDocs(
      query(historyCollection(safeUid), orderBy('playedAt', 'desc'), limit(100))
    );
    const docs = snap.docs;
    await Promise.all(docs.map((d) => deleteDoc(d.ref)));
    return docs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${safeUid}/listeningHistory`);
  }
}

export async function deleteHistoryEntry(userId: string, entryId: string): Promise<void> {
  const safeUid = assertValidId(userId, 'userId');
  const safeEntryId = assertValidId(entryId, 'entryId');
  const path = `users/${safeUid}/listeningHistory/${safeEntryId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'listeningHistory', safeEntryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
