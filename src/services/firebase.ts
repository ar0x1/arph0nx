/**
 * Firebase SDK initialization & structured error handling for arph0nx.
 * Explicitly binds to the provisioned Enterprise Firestore database ID.
 */

import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const firebaseProjectId: string = firebaseConfig.projectId;
export const firestoreDatabaseId: string = firebaseConfig.firestoreDatabaseId;
// NOTE (Milestone 7): no bootstrapped admin email exists. Administrator
// authorization is exclusively /admins/{uid} (Console-provisioned); see
// ADMIN_GUIDE.md. Never reintroduce email-based admin fallbacks.

const app: FirebaseApp = initializeApp(firebaseConfig);

// CRITICAL: Explicit databaseId is required for AI Studio provisioned Enterprise Firestore.
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth: Auth = getAuth(app);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ConnectionCheckResult {
  connected: boolean;
  latencyMs: number;
  projectId: string;
  databaseId: string;
  error?: string;
}

/**
 * Startup connectivity check against /test/connection sentinel document.
 * Detects offline or misconfigured database ID issues early.
 */
export async function testConnection(): Promise<ConnectionCheckResult> {
  const started = performance.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      connected: true,
      latencyMs: Math.round(performance.now() - started),
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return {
      connected: false,
      latencyMs: Math.round(performance.now() - started),
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      error: message,
    };
  }
}

export { app };
