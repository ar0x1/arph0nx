/**
 * Admin-side read/triage service.
 *
 * Every function here talks to Firestore admin-restricted collections
 * (/moderationQueue, /reports, /providers, /systemSettings) through the same
 * service-layer contract as the rest of the app. UI components never touch
 * Firestore directly, and all writes remain subject to the deployed security
 * rules (server-side RBAC is never bypassed from the client).
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type QueryConstraint,
} from 'firebase/firestore';
import type { ContentReport, ModerationQueueItem, ProviderConfigRecord } from '../types/models';
import { ReportStatus } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { assertValidId } from './validation';

const QUEUE_COL = 'moderationQueue';
const REPORTS_COL = 'reports';
const PROVIDERS_COL = 'providers';
const SETTINGS_COL = 'systemSettings';

export interface SystemSettingRecord {
  id: string;
  key?: string;
  value?: unknown;
  description?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

async function listBounded<T>(
  col: string,
  constraints: QueryConstraint[],
  fallbackConstraints: QueryConstraint[]
): Promise<T[]> {
  try {
    const snap = await getDocs(query(collection(db, col), ...constraints));
    return snap.docs.map((d) => d.data() as T);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, col), ...fallbackConstraints));
      return snap.docs.map((d) => d.data() as T);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, col);
    }
  }
}

/** Human review queue items (admin only). */
export async function listModerationQueue(maxItems = 30): Promise<ModerationQueueItem[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  return listBounded<ModerationQueueItem>(
    QUEUE_COL,
    [orderBy('createdAt', 'asc'), limit(n)],
    [limit(n)]
  );
}

/** Content reports, newest first (admin only). */
export async function listContentReports(maxItems = 30): Promise<ContentReport[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  return listBounded<ContentReport>(
    REPORTS_COL,
    [orderBy('createdAt', 'desc'), limit(n)],
    [limit(n)]
  );
}

/** Provider registry documents (admin only; no secrets stored). */
export async function listProviderConfigs(maxItems = 20): Promise<ProviderConfigRecord[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  return listBounded<ProviderConfigRecord>(PROVIDERS_COL, [limit(n)], [limit(n)]);
}

/** Platform thresholds & feature flags (admin only). */
export async function listSystemSettings(maxItems = 20): Promise<SystemSettingRecord[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  return listBounded<SystemSettingRecord>(SETTINGS_COL, [limit(n)], [limit(n)]);
}

/** Triage a moderation queue item. Enforced server-side by firestore.rules. */
export async function updateModerationItem(
  itemId: string,
  status: ModerationQueueItem['status'],
  reviewerId: string,
  notes?: string
): Promise<void> {
  const safeId = assertValidId(itemId, 'itemId');
  try {
    await updateDoc(doc(db, QUEUE_COL, safeId), {
      status,
      reviewerId: assertValidId(reviewerId, 'reviewerId'),
      ...(notes !== undefined ? { notes } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${QUEUE_COL}/${safeId}`);
  }
}

/** Triage a content report. Rules allow only status + updatedAt to change. */
export async function updateReportStatus(
  reportId: string,
  status: (typeof ReportStatus)[keyof typeof ReportStatus]
): Promise<void> {
  const safeId = assertValidId(reportId, 'reportId');
  try {
    await updateDoc(doc(db, REPORTS_COL, safeId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${REPORTS_COL}/${safeId}`);
  }
}
