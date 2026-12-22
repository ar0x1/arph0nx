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
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import type {
  AdminAuditEntry,
  ContentReport,
  ModerationQueueItem,
  ProviderConfigRecord,
} from '../types/models';
import { ModerationStatus, PlaylistVisibility, ReportStatus } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { assertValidId } from './validation';
import {
  buildAdminAuditEntry,
  baseAuditEntry,
  EMPTY_ADMIN_STATS,
  reportUpdatePlan,
  type AdminAuditInput,
  type AdminStats,
} from './adminPolicy';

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

// ---------------------------------------------------------------------------
// Milestone 6 — audit log (/adminLogs, append-only, best-effort)
// ---------------------------------------------------------------------------

const LOGS_COL = 'adminLogs';

/**
 * Append an immutable audit entry. Best-effort: audit failures never block the
 * admin action itself, and payloads degrade to the base schema (pre-Milestone-6
 * rules) when the optional reason/changeSummary fields are not yet allowed.
 */
export async function logAdminAction(input: AdminAuditInput): Promise<void> {
  const safeId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const entry = buildAdminAuditEntry(input, safeId);
  try {
    await setDoc(doc(db, LOGS_COL, safeId), { ...entry, createdAt: serverTimestamp() });
    return;
  } catch {
    // Fallback: rules without the optional fields (deploy pre-M6).
    try {
      await setDoc(doc(db, LOGS_COL, safeId), {
        ...baseAuditEntry(entry),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Audit trail unavailable — never break the operator action.
    }
  }
}

/** Recent administrative activity, newest first (bounded, no listeners). */
export async function listAdminActions(maxItems = 30): Promise<AdminAuditEntry[]> {
  const n = Math.min(Math.max(maxItems, 1), 50);
  return listBounded<AdminAuditEntry>(
    LOGS_COL,
    [orderBy('createdAt', 'desc'), limit(n)],
    [limit(n)]
  );
}

// ---------------------------------------------------------------------------
// Milestone 6 — overview statistics (bounded counts, Spark-compatible)
// ---------------------------------------------------------------------------

async function countWhere(col: string, field: string, value: unknown): Promise<number | null> {
  try {
    const snap = await getCountFromServer(query(collection(db, col), where(field, '==', value)));
    return snap.data().count;
  } catch {
    return null;
  }
}

async function countAll(col: string): Promise<number | null> {
  try {
    const snap = await getCountFromServer(collection(db, col));
    return snap.data().count;
  } catch {
    return null;
  }
}

/**
 * Real Firestore-derived statistics for the admin overview. Uses aggregate
 * count queries (standard Firestore — no paid tier). Any failure yields null
 * so the UI can show "—" instead of inventing numbers.
 */
export async function getAdminStats(): Promise<AdminStats> {
  const [approved, pending, rejected, flagged, archived, artists, activeGenres, playlists, openReports] =
    await Promise.all([
      countWhere('tracks', 'moderationStatus', ModerationStatus.APPROVED),
      countWhere('tracks', 'moderationStatus', ModerationStatus.PENDING),
      countWhere('tracks', 'moderationStatus', ModerationStatus.REJECTED),
      countWhere('tracks', 'moderationStatus', ModerationStatus.FLAGGED),
      countWhere('tracks', 'moderationStatus', ModerationStatus.ARCHIVED),
      countAll('artists'),
      countWhere('genres', 'isActive', true),
      countWhere('playlists', 'visibility', PlaylistVisibility.PUBLIC),
      countWhere('reports', 'status', ReportStatus.OPEN),
    ]);
  const stats: AdminStats = {
    approved,
    pending,
    rejected,
    flagged,
    archived,
    artists,
    activeGenres,
    publicPlaylists: playlists,
    openReports,
    approximate: false,
  };
  return stats ?? EMPTY_ADMIN_STATS;
}

// ---------------------------------------------------------------------------
// Milestone 6 — report triage with documented resolution
// ---------------------------------------------------------------------------

/**
 * Update a report status, attaching the admin's resolution note. Falls back to
 * a status-only write when deployed rules predate the resolution field
 * (pre-Milestone-6 rules allow only status + updatedAt).
 */
export async function updateReportWithResolution(
  reportId: string,
  status: (typeof ReportStatus)[keyof typeof ReportStatus],
  resolution?: unknown
): Promise<void> {
  const safeId = assertValidId(reportId, 'reportId');
  const plan = reportUpdatePlan({ reportId: safeId, status, resolution });
  try {
    await updateDoc(doc(db, REPORTS_COL, safeId), {
      ...plan.payload,
      updatedAt: serverTimestamp(),
    });
    return;
  } catch (error) {
    // Rules without `resolution` → retry status-only before surfacing failure.
    try {
      await updateDoc(doc(db, REPORTS_COL, safeId), {
        ...plan.fallbackPayload,
        updatedAt: serverTimestamp(),
      });
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.UPDATE, `${REPORTS_COL}/${safeId}`);
    }
    void error;
  }
}

// ---------------------------------------------------------------------------
// Milestone 6 — provider + system settings writes (admin only)
// ---------------------------------------------------------------------------

/** Toggle a provider integration on/off without deleting its catalogue records. */
export async function setProviderEnabled(
  providerId: string,
  enabled: boolean
): Promise<void> {
  const safeId = assertValidId(providerId, 'providerId');
  try {
    const ref = doc(db, PROVIDERS_COL, safeId);
    await updateDoc(ref, {
      status: enabled ? 'configured_unverified' : 'disabled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PROVIDERS_COL}/${safeId}`);
  }
}

/** Shape of /systemSettings documents as validated by firestore.rules. */
export interface SystemSettingsDoc {
  id: string;
  aiAutoApproveThreshold: number;
  aiQueueThreshold: number;
  allowUserSubmissions: boolean;
  maintenanceMode: boolean;
  updatedBy?: string;
  updatedAt?: unknown;
}

/** Edit platform toggles (admin; AI thresholds are legacy knobs — AI stays off). */
export async function updateSystemSettings(
  docId: string,
  patch: Partial<Pick<SystemSettingsDoc, 'aiAutoApproveThreshold' | 'aiQueueThreshold' | 'allowUserSubmissions' | 'maintenanceMode'>>,
  actorId: string
): Promise<void> {
  const safeId = assertValidId(docId, 'settingId');
  try {
    await updateDoc(doc(db, SETTINGS_COL, safeId), {
      ...patch,
      updatedBy: assertValidId(actorId, 'actorId'),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SETTINGS_COL}/${safeId}`);
  }
}

/** Read the first platform settings document (bounded: 1 doc). */
export async function getSystemSettingsDoc(): Promise<SystemSettingsDoc | null> {
  try {
    const snap = await getDocs(query(collection(db, SETTINGS_COL), limit(1)));
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<SystemSettingsDoc, 'id'>) };
  } catch {
    return null;
  }
}
