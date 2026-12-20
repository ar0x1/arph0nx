/**
 * User profile & isolated PII service.
 * Public-safe preferences live at /users/{userId}.
 * Email / PII lives strictly at /users/{userId}/private/info.
 */

import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { AccountStatus, type UserPrivateInfo, type UserProfile } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  assertValidId,
  EMAIL_REGEX,
  LIMITS,
  sanitizeHttpsUrl,
  sanitizeString,
  sanitizeStringArray,
} from './validation';

const USERS_COL = 'users';

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `${USERS_COL}/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, USERS_COL, safeUid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserPrivateInfo(userId: string): Promise<UserPrivateInfo | null> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `${USERS_COL}/${safeUid}/private/info`;
  try {
    const snap = await getDoc(doc(db, USERS_COL, safeUid, 'private', 'info'));
    if (!snap.exists()) return null;
    return snap.data() as UserPrivateInfo;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureUserProfile(params: {
  userId: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  profileImage?: string;
}): Promise<UserProfile | null> {
  const safeUid = assertValidId(params.userId, 'userId');
  if (!params.emailVerified) {
    // Firestore Security Rules strictly mandate verified emails for profile writes.
    return null;
  }
  const safeEmail = params.email.trim();
  if (!EMAIL_REGEX.test(safeEmail)) {
    throw new Error('A valid email address is required for user profile creation.');
  }

  const profileRef = doc(db, USERS_COL, safeUid);
  const privateRef = doc(db, USERS_COL, safeUid, 'private', 'info');

  try {
    const existing = await getDoc(profileRef);
    if (existing.exists()) {
      return existing.data() as UserProfile;
    }

    const safeName = sanitizeString(params.displayName || 'Listener', LIMITS.DISPLAY_NAME_MAX) || 'Listener';
    const safePhoto = params.profileImage ? sanitizeHttpsUrl(params.profileImage, false) : '';

    const batch = writeBatch(db);
    const now = serverTimestamp();

    const newProfile: UserProfile = {
      userId: safeUid,
      displayName: safeName,
      profileImage: safePhoto,
      preferredGenres: ['phonk'],
      preferredLanguages: ['English'],
      accountCreatedAt: now,
      updatedAt: now,
      accountStatus: AccountStatus.ACTIVE,
    };

    const newPrivate: UserPrivateInfo = {
      userId: safeUid,
      email: safeEmail,
      emailVerified: params.emailVerified,
      accountCreatedAt: now,
      updatedAt: now,
    };

    batch.set(profileRef, newProfile);
    batch.set(privateRef, newPrivate);
    await batch.commit();

    const created = await getDoc(profileRef);
    return created.exists() ? (created.data() as UserProfile) : newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${USERS_COL}/${safeUid}`);
  }
}

export async function updateUserProfile(
  userId: string,
  updates: {
    displayName?: string;
    profileImage?: string;
    preferredGenres?: string[];
    preferredLanguages?: string[];
  }
): Promise<void> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `${USERS_COL}/${safeUid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const safeName = sanitizeString(updates.displayName, LIMITS.DISPLAY_NAME_MAX);
    if (!safeName) throw new Error('Display name cannot be empty.');
    payload.displayName = safeName;
  }
  if (updates.profileImage !== undefined) {
    payload.profileImage = sanitizeHttpsUrl(updates.profileImage, false);
  }
  if (updates.preferredGenres !== undefined) {
    payload.preferredGenres = sanitizeStringArray(
      updates.preferredGenres,
      LIMITS.PREFERRED_GENRES_MAX,
      64
    );
  }
  if (updates.preferredLanguages !== undefined) {
    payload.preferredLanguages = sanitizeStringArray(
      updates.preferredLanguages,
      LIMITS.PREFERRED_LANGUAGES_MAX,
      32
    );
  }

  try {
    await updateDoc(doc(db, USERS_COL, safeUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPrivateEmailVerification(
  userId: string,
  email: string,
  emailVerified: boolean
): Promise<void> {
  const safeUid = assertValidId(userId, 'userId');
  const path = `${USERS_COL}/${safeUid}/private/info`;
  try {
    await setDoc(
      doc(db, USERS_COL, safeUid, 'private', 'info'),
      {
        userId: safeUid,
        email: email.trim(),
        emailVerified,
        accountCreatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
