/**
 * adminPolicy — pure decision logic for the Admin Control Center (Milestone 6).
 *
 * No Firebase, no React, no side effects: every helper here is a deterministic
 * function of its inputs so moderation rules can be unit-tested offline and
 * audited by reading this file alone.
 *
 * Policy invariants:
 *  - Rejecting or flagging content ALWAYS requires a human-written reason.
 *  - Only music-related content may be approved (non-music categories are
 *    reject-only).
 *  - Genres that are actively referenced (or have child subgenres) are never
 *    deleted — they are deactivated instead (safe migration path).
 *  - Playlists are archived by revoking public visibility (no data is
 *    destroyed); private user playlists require an explicit moderation reason.
 *  - Audit entries are append-only; optional fields degrade gracefully to the
 *    base payload if deployed rules predate Milestone 6.
 */

import { ModerationStatus, PlaylistVisibility, ReportStatus } from '../types/models';
import { sanitizeAuditOptional, sanitizeReason, sanitizeResolution } from './validation';

// ---------------------------------------------------------------------------
// Reasons
// ---------------------------------------------------------------------------

/** Moderation actions that may never be executed without a reason. */
export const REASON_REQUIRED_ACTIONS = [
  'reject',
  'flag',
  'archive',
  'playlist_archive',
  'report_resolve',
  'report_dismiss',
] as const;

export type ReasonRequiredAction = (typeof REASON_REQUIRED_ACTIONS)[number];

export function isReasonRequired(action: string): boolean {
  return (REASON_REQUIRED_ACTIONS as readonly string[]).includes(action);
}

/** Throws when a required reason is missing/blank — called before any write. */
export function assertReason(action: string, reason: unknown): string {
  const clean = sanitizeReason(reason);
  if (isReasonRequired(action) && !clean) {
    throw new Error(
      `A written reason is required for "${action}" — moderation decisions must be documented.`
    );
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Track moderation decisions
// ---------------------------------------------------------------------------

export type TrackDecision = 'approve' | 'reject' | 'flag' | 'archive';

/** Non-music report categories that block approval of the underlying track. */
export const BLOCKING_CATEGORIES = ['non_music', 'copyright', 'unauthorized_media'] as const;

export function trackDecisionStatus(decision: TrackDecision): ModerationStatus {
  switch (decision) {
    case 'approve':
      return ModerationStatus.APPROVED;
    case 'reject':
      return ModerationStatus.REJECTED;
    case 'flag':
      return ModerationStatus.FLAGGED;
    case 'archive':
      return ModerationStatus.ARCHIVED;
  }
}

/** Music-only gate: approval is refused for known non-music content signals. */
export function canApproveTrack(input: {
  isMusicRelated: boolean;
  blockingCategory?: string | null;
}): { allowed: boolean; reason: string } {
  if (input.blockingCategory && (BLOCKING_CATEGORIES as readonly string[]).includes(input.blockingCategory)) {
    return {
      allowed: false,
      reason: `Rights/non-music report (${input.blockingCategory}) is open — resolve it first.`,
    };
  }
  if (!input.isMusicRelated) {
    return { allowed: false, reason: 'Entry is not marked music-related.' };
  }
  return { allowed: true, reason: '' };
}

// ---------------------------------------------------------------------------
// Moderation queue mapping (queue statuses are pending|in_review|approved|rejected)
// ---------------------------------------------------------------------------

export type QueueTriage = 'approve' | 'reject' | 'flag' | 'review';

export function queueStatusFor(triage: QueueTriage): 'in_review' | 'approved' | 'rejected' {
  switch (triage) {
    case 'approve':
      return 'approved';
    case 'reject':
      return 'rejected';
    // "Flag for review" maps onto in_review with a FLAGGED note — the queue
    // schema has no separate flagged state (documented in MODERATION_GUIDE).
    case 'flag':
    case 'review':
      return 'in_review';
  }
}

// ---------------------------------------------------------------------------
// Genre deletion safety
// ---------------------------------------------------------------------------

export type GenreDeletePlan =
  | { action: 'delete'; message: '' }
  | { action: 'deactivate'; message: string }
  | { action: 'block'; message: string };

/**
 * Never delete a genre that is actively referenced by catalogue entries or
 * has child subgenres — deactivate it instead so existing track assignments
 * keep resolving (safe migration; no data loss).
 */
export function genreDeletionPlan(input: {
  slug: string;
  referencedByTracks: boolean;
  childCount: number;
}): GenreDeletePlan {
  const reasons: string[] = [];
  if (input.referencedByTracks) reasons.push('catalogue tracks reference it');
  if (input.childCount > 0) reasons.push(`${input.childCount} subgenre(s) hang off it`);
  if (reasons.length === 0) return { action: 'delete', message: '' };
  return {
    action: 'deactivate',
    message: `"${input.slug}" is not safe to delete (${reasons.join(', ')}). Deactivate it instead — existing assignments keep working and it can be re-activated anytime.`,
  };
}

// ---------------------------------------------------------------------------
// Playlist moderation
// ---------------------------------------------------------------------------

export interface PlaylistMutation {
  updates: Record<string, unknown>;
  auditSummary: string;
}

/**
 * Archive = revoke public visibility (data preserved, publicly hidden).
 * Private user playlists require an explicit moderation reason first.
 */
export function playlistArchivePlan(input: {
  playlistId: string;
  title: string;
  visibility: PlaylistVisibility | string;
  reason: string;
}): PlaylistMutation {
  const reason = assertReason('playlist_archive', input.reason);
  return {
    updates: { visibility: PlaylistVisibility.PRIVATE },
    auditSummary: `Archived playlist "${input.title}" (was ${input.visibility}) — ${reason}`,
  };
}

export function playlistFeaturePlan(input: {
  playlistId: string;
  title: string;
  featured: boolean;
}): PlaylistMutation {
  return {
    updates: { isFeatured: input.featured },
    auditSummary: input.featured
      ? `Featured playlist "${input.title}"`
      : `Unfeatured playlist "${input.title}"`,
  };
}

// ---------------------------------------------------------------------------
// Report triage
// ---------------------------------------------------------------------------

export interface ReportUpdatePlan {
  /** Primary update attempt (Milestone 6 fields). */
  payload: Record<string, unknown>;
  /** Fallback if deployed rules predate the resolution field. */
  fallbackPayload: Record<string, unknown>;
  auditSummary: string;
}

export function requiresReasonForReportStatus(status: ReportStatus): boolean {
  return status === ReportStatus.RESOLVED || status === ReportStatus.DISMISSED;
}

export function reportUpdatePlan(input: {
  reportId: string;
  status: ReportStatus;
  resolution?: unknown;
}): ReportUpdatePlan {
  const needsReason = requiresReasonForReportStatus(input.status);
  const resolution = sanitizeResolution(input.resolution);
  if (needsReason && !resolution) {
    throw new Error(
      `A resolution note is required when marking a report "${input.status}".`
    );
  }
  const payload: Record<string, unknown> = { status: input.status };
  if (resolution) payload.resolution = resolution;
  return {
    payload,
    fallbackPayload: { status: input.status },
    auditSummary: resolution
      ? `Report ${input.reportId} → ${input.status}: ${resolution}`
      : `Report ${input.reportId} → ${input.status}`,
  };
}

// ---------------------------------------------------------------------------
// Audit entries (/adminLogs — base payload matches deployed rules; optional
// fields (reason, changeSummary) are added only when provided)
// ---------------------------------------------------------------------------

export interface AdminAuditInput {
  actorId: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  reason?: unknown;
  /** Previous → updated values, human formatted (e.g. "status: pending → approved"). */
  changeSummary?: unknown;
}

export function buildAdminAuditEntry(input: AdminAuditInput, id: string) {
  const entry: Record<string, unknown> = {
    id,
    actorId: input.actorId,
    action: sanitizeReason(input.action, 120),
    targetCollection: sanitizeReason(input.targetCollection, 64),
    targetId: input.targetId,
    summary: sanitizeReason(input.summary, 500),
  };
  const reason = sanitizeAuditOptional(input.reason);
  const changeSummary = sanitizeAuditOptional(input.changeSummary);
  if (reason) entry.reason = reason;
  if (changeSummary) entry.changeSummary = changeSummary;
  return entry;
}

/** Strip optional fields — create payload that matches pre-M6 deployed rules. */
export function baseAuditEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const { reason: _r, changeSummary: _c, ...base } = entry;
  return base;
}

// ---------------------------------------------------------------------------
// Overview statistics (bounded Firestore counts with honest fallbacks)
// ---------------------------------------------------------------------------

export interface AdminStats {
  approved: number | null;
  pending: number | null;
  rejected: number | null;
  flagged: number | null;
  archived: number | null;
  artists: number | null;
  activeGenres: number | null;
  publicPlaylists: number | null;
  openReports: number | null;
  /** True when any count is a bounded lower bound (≥) instead of exact. */
  approximate: boolean;
}

export const EMPTY_ADMIN_STATS: AdminStats = {
  approved: null,
  pending: null,
  rejected: null,
  flagged: null,
  archived: null,
  artists: null,
  activeGenres: null,
  publicPlaylists: null,
  openReports: null,
  approximate: false,
};

/** Render a count for the dashboard: exact, "≥N" when bounded, "—" when unknown. */
export function formatStat(value: number | null, approximate: boolean): string {
  if (value === null) return '—';
  return approximate ? `≥${value}` : String(value);
}

// ---------------------------------------------------------------------------
// Artist duplicate guard
// ---------------------------------------------------------------------------

/** First artist (if any) whose name matches case/whitespace-insensitively. */
export function findDuplicateArtistName<T extends { name: string }>(
  name: string,
  existing: T[]
): T | null {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;
  return existing.find((a) => a.name.trim().toLowerCase() === needle) ?? null;
}
