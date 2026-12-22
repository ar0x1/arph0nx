/**
 * Dynamic Genre Taxonomy Service
 * Administrators can introduce, edit, or deactivate genres directly in Firestore
 * without changing application code.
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
  updateDoc,
  where,
} from 'firebase/firestore';
import type { Genre } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { assertValidSlug, LIMITS, sanitizeHttpsUrl, sanitizeString, toSlug } from './validation';

const GENRES_COL = 'genres';

export async function listActiveGenres(maxItems = 50): Promise<Genre[]> {
  try {
    const q = query(
      collection(db, GENRES_COL),
      where('isActive', '==', true),
      orderBy('sortOrder', 'asc'),
      orderBy('name', 'asc'),
      limit(Math.min(maxItems, 100))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Genre);
  } catch (error) {
    // Fallback without sortOrder composite index if index is still building
    try {
      const fallbackQ = query(
        collection(db, GENRES_COL),
        where('isActive', '==', true),
        limit(Math.min(maxItems, 100))
      );
      const snap = await getDocs(fallbackQ);
      const items = snap.docs.map((d) => d.data() as Genre);
      return items.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, GENRES_COL);
    }
  }
}

/**
 * Admin view: every genre document (including inactive), bounded.
 * Non-admin callers are rejected server-side by firestore.rules.
 */
export async function listAllGenres(maxItems = 100): Promise<Genre[]> {
  try {
    const q = query(collection(db, GENRES_COL), limit(Math.min(maxItems, 200)));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Genre)
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, GENRES_COL);
  }
}

export async function getGenreBySlug(slug: string): Promise<Genre | null> {
  const safeSlug = assertValidSlug(slug, 'genreSlug');
  const path = `${GENRES_COL}/${safeSlug}`;
  try {
    const snap = await getDoc(doc(db, GENRES_COL, safeSlug));
    return snap.exists() ? (snap.data() as Genre) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertGenre(input: {
  name: string;
  slug?: string;
  description: string;
  parentGenre?: string;
  categoryImage?: string;
  isFeatured?: boolean;
  isActive?: boolean;
  sortOrder?: number;
}): Promise<Genre> {
  const slug = assertValidSlug(input.slug || toSlug(input.name), 'slug');
  const safeName = sanitizeString(input.name, LIMITS.GENRE_NAME_MAX);
  if (!safeName) throw new Error('Genre name is required.');

  const path = `${GENRES_COL}/${slug}`;
  const docRef = doc(db, GENRES_COL, slug);

  try {
    const existing = await getDoc(docRef);
    const now = serverTimestamp();

    const genreDoc: Genre = {
      id: slug,
      name: safeName,
      slug,
      description: sanitizeString(input.description, LIMITS.DESCRIPTION_MAX),
      parentGenre: input.parentGenre ? toSlug(input.parentGenre) : '',
      categoryImage: input.categoryImage ? sanitizeHttpsUrl(input.categoryImage, false) : '',
      isFeatured: Boolean(input.isFeatured),
      isActive: input.isActive !== false,
      sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : 100,
      createdAt: existing.exists() ? (existing.data() as Genre).createdAt : now,
      updatedAt: now,
    };

    if (existing.exists()) {
      await updateDoc(docRef, {
        name: genreDoc.name,
        slug: genreDoc.slug,
        description: genreDoc.description,
        parentGenre: genreDoc.parentGenre,
        categoryImage: genreDoc.categoryImage,
        isFeatured: genreDoc.isFeatured,
        isActive: genreDoc.isActive,
        sortOrder: genreDoc.sortOrder,
        updatedAt: now,
      });
    } else {
      await setDoc(docRef, genreDoc);
    }

    return genreDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGenre(slug: string): Promise<void> {
  const safeSlug = assertValidSlug(slug, 'genreSlug');
  const path = `${GENRES_COL}/${safeSlug}`;
  try {
    await deleteDoc(doc(db, GENRES_COL, safeSlug));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Whether any catalogue track uses this genre as its primary assignment
 * (bounded: reads at most 1 document). Used by the admin safe-delete guard —
 * referenced genres are deactivated, never deleted (Milestone 6 §7).
 */
export async function isGenreReferenced(slug: string): Promise<boolean> {
  const safeSlug = assertValidSlug(slug, 'genreSlug');
  try {
    const snap = await getDocs(
      query(collection(db, 'tracks'), where('primaryGenre', '==', safeSlug), limit(1))
    );
    return !snap.empty;
  } catch {
    // Unknown reference state → treat as referenced (conservative: never delete).
    return true;
  }
}

/** Count child subgenres of a slug (bounded: at most 50 genre docs read). */
export async function countChildGenres(slug: string): Promise<number> {
  const safeSlug = assertValidSlug(slug, 'genreSlug');
  try {
    const snap = await getDocs(
      query(collection(db, GENRES_COL), where('parentGenre', '==', safeSlug), limit(50))
    );
    return snap.size;
  } catch {
    return 0;
  }
}
