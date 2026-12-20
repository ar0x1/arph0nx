/**
 * Firebase Authentication Service for arph0nx.
 *
 * Google Sign-In is pre-configured via Google AI Studio's native Firebase setup
 * and uses signInWithPopup (required for embedded preview origins).
 *
 * Email/Password sign-in and registration are implemented here, and honestly
 * report auth/operation-not-allowed if the provider is not yet enabled in the
 * Firebase Console.
 */

import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from './firebase';
import { ensureUserProfile } from './userService';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isBootstrappedAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

export function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password authentication is not enabled in the Firebase Console yet. Use Google Sign-In, or enable Email/Password under Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/email-already-in-use':
      return 'An account already exists for that email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed.';
  }
}

export async function signInWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  const user = credential.user;
  if (user.email) {
    await ensureUserProfile({
      userId: user.uid,
      displayName: user.displayName || user.email.split('@')[0],
      email: user.email,
      emailVerified: user.emailVerified,
      profileImage: user.photoURL || '',
    });
  }
  return user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  const user = credential.user;
  if (user.email && user.emailVerified) {
    await ensureUserProfile({
      userId: user.uid,
      displayName: user.displayName || user.email.split('@')[0],
      email: user.email,
      emailVerified: true,
      profileImage: user.photoURL || '',
    });
  }
  return user;
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<User> {
  const credential = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password
  );
  const user = credential.user;
  const cleanName = params.displayName.trim().slice(0, 80);
  if (cleanName) {
    await updateProfile(user, { displayName: cleanName });
  }
  await sendEmailVerification(user);
  return user;
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function logout(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}
