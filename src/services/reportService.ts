/**
 * Report Service — user-facing content reports (Milestone 6 §10).
 *
 * Signed-in, email-verified users may file one bounded report per track
 * document; the report lands in /reports with status "open" and
 * reporterId forced to the caller by firestore.rules (clients can never
 * spoof another reporter). Admin triage lives in adminService.
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { ReportCategory, ReportStatus, type ContentReport } from '../types/models';
import { assertValidId, sanitizeString } from './validation';

const REPORTS_COL = 'reports';

export interface ReportDraft {
  trackId: string;
  category: ReportCategory;
  details: string;
}

/** Validate + normalise a report draft. Throws on missing/invalid input. */
export function buildReportDraft(input: ReportDraft): ReportDraft {
  const trackId = assertValidId(input.trackId, 'trackId');
  const category = input.category as ReportCategory;
  if (!Object.values(ReportCategory).includes(category)) {
    throw new Error('Choose a valid report category.');
  }
  const details = sanitizeString(input.details, 1000);
  if (details.length < 4) {
    throw new Error('Describe the problem (at least a few words).');
  }
  return { trackId, category, details };
}

/**
 * File a content report. Requires a signed-in, verified account (enforced
 * server-side). Bounded: one lightweight create, no listeners.
 */
export async function createContentReport(draft: ReportDraft): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to file a report.');
  if (!user.emailVerified) throw new Error('Verify your email before filing reports.');

  const clean = buildReportDraft(draft);
  const id = `rpt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(doc(db, REPORTS_COL, id), {
      id,
      reporterId: user.uid,
      trackId: clean.trackId,
      category: clean.category,
      details: clean.details,
      status: ReportStatus.OPEN,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${REPORTS_COL}/${id}`);
  }
}

/** Reports the current user filed about one track (bounded, dedupe guard). */
export async function countMyReportsForTrack(trackId: string): Promise<number> {
  const user = auth.currentUser;
  if (!user) return 0;
  try {
    const snap = await getDocs(
      query(
        collection(db, REPORTS_COL),
        where('trackId', '==', trackId),
        where('reporterId', '==', user.uid),
        limit(5)
      )
    );
    return snap.size;
  } catch {
    return 0;
  }
}

/** Public category labels re-exported for filing UI. */
export { ReportCategory };
