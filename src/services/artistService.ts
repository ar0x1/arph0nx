/**
 * Artists Catalog Service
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
  where,
} from 'firebase/firestore';
import type { Artist } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  assertValidId,
  assertValidSlug,
  LIMITS,
  sanitizeHttpsUrl,
  sanitizeString,
  sanitizeStringArray,
  toSlug,
} from './validation';

const ARTISTS_COL = 'artists';

export async function listActiveArtists(maxItems = 30): Promise<Artist[]> {
  try {
    const q = query(
      collection(db, ARTISTS_COL),
      where('isActive', '==', true),
      orderBy('name', 'asc'),
      limit(Math.min(maxItems, 50))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Artist);
  } catch (error) {
    try {
      const fallbackQ = query(
        collection(db, ARTISTS_COL),
        where('isActive', '==', true),
        limit(Math.min(maxItems, 50))
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs
        .map((d) => d.data() as Artist)
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, ARTISTS_COL);
    }
  }
}

export async function getArtistById(artistId: string): Promise<Artist | null> {
  const safeId = assertValidId(artistId, 'artistId');
  try {
    const snap = await getDoc(doc(db, ARTISTS_COL, safeId));
    return snap.exists() ? (snap.data() as Artist) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${ARTISTS_COL}/${safeId}`);
  }
}

export async function upsertArtist(input: {
  id: string;
  name: string;
  slug?: string;
  bio: string;
  profileImage?: string;
  primaryGenres?: string[];
  trackIds?: string[];
  sourceReferences?: string[];
  isVerified?: boolean;
  isActive?: boolean;
}): Promise<Artist> {
  const safeId = assertValidId(input.id, 'artistId');
  const safeSlug = assertValidSlug(input.slug || toSlug(input.name), 'slug');
  const now = serverTimestamp();
  const ref = doc(db, ARTISTS_COL, safeId);

  try {
    const existing = await getDoc(ref);
    const payload: Artist = {
      id: safeId,
      name: sanitizeString(input.name, LIMITS.ARTIST_NAME_MAX),
      slug: safeSlug,
      bio: sanitizeString(input.bio, 1200),
      profileImage: input.profileImage ? sanitizeHttpsUrl(input.profileImage, false) : '',
      primaryGenres: sanitizeStringArray(input.primaryGenres ?? [], 8, 64),
      trackIds: sanitizeStringArray(input.trackIds ?? [], 50, 128),
      sourceReferences: sanitizeStringArray(input.sourceReferences ?? [], 10, 300),
      isVerified: Boolean(input.isVerified),
      isActive: input.isActive !== false,
      createdAt: existing.exists() ? (existing.data() as Artist).createdAt : now,
      updatedAt: now,
    };
    await setDoc(ref, payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${ARTISTS_COL}/${safeId}`);
  }
}

export async function deleteArtist(artistId: string): Promise<void> {
  const safeId = assertValidId(artistId, 'artistId');
  try {
    await deleteDoc(doc(db, ARTISTS_COL, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ARTISTS_COL}/${safeId}`);
  }
}
