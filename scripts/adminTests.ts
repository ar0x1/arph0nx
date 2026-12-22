/**
 * Milestone 6 Admin Control Center test suite — deterministic, offline.
 *
 *   npm run test:admin   (tsx scripts/adminTests.ts)
 *
 * Covers (per §17):
 *   1. Unauthorized / admin dashboard access gates
 *   2. Rejection & flag decisions requiring written reasons
 *   3. Submission approval music-only gate
 *   4. Catalogue metadata editing (incl. artwork references)
 *   5. Genre deletion safety (referenced → deactivate, never delete)
 *   6. Artist duplicate guard
 *   7. Playlist feature / archive plans (reason required, data preserved)
 *   8. User report resolution requirements + draft validation
 *   9. Rights-related archiving (playback disabling) status mapping
 *  10. Audit log payload shape (rules-compatible, optional context)
 *  11. Overview statistics formatting (no invented numbers)
 *  12. User data privacy — unauthenticated users cannot file reports
 *
 * No network, no Firestore, no AI.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  EMPTY_ADMIN_STATS,
  assertReason,
  baseAuditEntry,
  buildAdminAuditEntry,
  canApproveTrack,
  findDuplicateArtistName,
  formatStat,
  genreDeletionPlan,
  isReasonRequired,
  playlistArchivePlan,
  playlistFeaturePlan,
  queueStatusFor,
  reportUpdatePlan,
  requiresReasonForReportStatus,
  trackDecisionStatus,
} from '../src/services/adminPolicy';
import {
  CLASSIFICATION_THRESHOLDS,
  routeClassificationToModerationStatus,
} from '../src/services/aiClassificationService';
import { buildMetadataPatch } from '../src/services/trackService';
import { buildReportDraft, createContentReport } from '../src/services/reportService';
import {
  ContentType,
  ModerationStatus,
  PlaylistVisibility,
  ReportCategory,
  ReportStatus,
} from '../src/types/models';

let passed = 0;
const failures: string[] = [];

function ok(cond: unknown, label: string): void {
  if (cond) passed += 1;
  else failures.push(label);
}

function eq(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else {
    failures.push(
      `${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function throws(fn: () => unknown, label: string): void {
  try {
    fn();
    failures.push(`${label} — expected an error, none thrown`);
  } catch {
    passed += 1;
  }
}

async function main(): Promise<void> {
  // ---------------------------------------------------------------------------
  // 1. Dashboard access gates — /admins allowlist ONLY (Milestone 7)
  //
  // The owner-email fallback was removed from rules, client code, and docs.
  // These regression scans fail if it is ever reintroduced.
  // ---------------------------------------------------------------------------
  const rulesText = readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8');
  const isAdminIdx = rulesText.indexOf('function isAdmin()');
  ok(isAdminIdx > -1, 'firestore.rules defines isAdmin()');
  const isAdminBlock = rulesText.slice(isAdminIdx, isAdminIdx + 300);
  ok(
    isAdminBlock.includes('exists(/databases/$(database)/documents/admins/$(request.auth.uid))'),
    'isAdmin() requires the /admins/{uid} allowlist document'
  );
  ok(!isAdminBlock.includes('token.email'), 'isAdmin() contains NO email-based authorization');
  ok(!/email\s*==/.test(rulesText), 'firestore.rules has no email-equality admin path anywhere');
  ok(!rulesText.includes('killtoneizuku'), 'no hardcoded owner email remains in firestore.rules');
  ok(
    rulesText.includes('allow list, create, update, delete: if false'),
    '/admins allowlist has zero client writes'
  );

  // Client source must not reintroduce email-based admin either.
  const srcFiles: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) srcFiles.push(full);
    }
  };
  walk(join(process.cwd(), 'src'));
  const emailAdminHits = srcFiles.filter((f) => {
    const text = readFileSync(f, 'utf8');
    return text.includes('killtoneizuku') || text.includes('BOOTSTRAPPED_ADMIN_EMAIL');
  });
  eq(emailAdminHits, [], 'no owner-email admin material anywhere in src/');

  const appContextText = readFileSync(
    join(process.cwd(), 'src/app/appContext.tsx'),
    'utf8'
  );
  ok(
    appContextText.includes('const isAdmin = allowlistedAdmin'),
    'frontend isAdmin derives solely from the /admins allowlist lookup'
  );
  ok(
    !appContextText.includes('isBootstrappedAdmin'),
    'frontend no longer imports any email-based admin helper'
  );

  ok(isReasonRequired('reject') && isReasonRequired('flag'), 'reject/flag require reasons');
  ok(!isReasonRequired('approve'), 'approve does not force a reason');

  // ---------------------------------------------------------------------------
  // 2. Rejection / flag reasons
  // ---------------------------------------------------------------------------
  eq(
    assertReason('approve', ''),
    '',
    'approve with no reason passes through empty'
  );
  eq(
    assertReason('reject', '  Non-music podcast episode  '),
    'Non-music podcast episode',
    'reason is trimmed and kept'
  );
  throws(() => assertReason('reject', ''), 'reject without a reason throws');
  throws(() => assertReason('reject', '   '), 'reject with whitespace-only reason throws');
  throws(() => assertReason('flag', undefined), 'flag without a reason throws');
  throws(() => assertReason('archive', ''), 'archive without a reason throws');
  throws(
    () => reportUpdatePlan({ reportId: 'r1', status: ReportStatus.RESOLVED }),
    'resolved report without resolution throws'
  );
  throws(
    () => reportUpdatePlan({ reportId: 'r1', status: ReportStatus.DISMISSED }),
    'dismissed report without resolution throws'
  );
  ok(requiresReasonForReportStatus(ReportStatus.RESOLVED), 'resolved requires a note');
  ok(!requiresReasonForReportStatus(ReportStatus.REVIEWING), 'reviewing does not require a note');

  // ---------------------------------------------------------------------------
  // 3. Music-only approval gate
  // ---------------------------------------------------------------------------
  ok(canApproveTrack({ isMusicRelated: true }).allowed, 'music-related track may be approved');
  ok(
    !canApproveTrack({ isMusicRelated: false }).allowed,
    'non-music entry cannot be approved'
  );
  ok(
    !canApproveTrack({ isMusicRelated: true, blockingCategory: 'non_music' }).allowed,
    'open non-music report blocks approval'
  );
  ok(
    !canApproveTrack({ isMusicRelated: true, blockingCategory: 'copyright' }).allowed,
    'open copyright report blocks approval'
  );

  // Deterministic classifier routing (music-only; no AI inference runs in M7):
  // non-music must route to REJECTED and never reach approval via confidence.
  ok(
    routeClassificationToModerationStatus({ isMusicRelated: false, confidence: 0.99 }) ===
      ModerationStatus.REJECTED,
    'non-music classification rejects even at max confidence'
  );
  ok(
    routeClassificationToModerationStatus({
      isMusicRelated: true,
      confidence: CLASSIFICATION_THRESHOLDS.AUTO_APPROVE_MIN,
    }) === ModerationStatus.APPROVED,
    'music at auto-approve threshold routes to approved'
  );
  ok(
    routeClassificationToModerationStatus({
      isMusicRelated: true,
      confidence: CLASSIFICATION_THRESHOLDS.MODERATION_QUEUE_MIN,
    }) === ModerationStatus.PENDING,
    'music at queue threshold routes to pending (manual review)'
  );
  ok(
    routeClassificationToModerationStatus({ isMusicRelated: true, confidence: 0.1 }) ===
      ModerationStatus.FLAGGED,
    'low-confidence music routes to flagged, not approved'
  );

  // ---------------------------------------------------------------------------
  // 4. Catalogue metadata editing
  // ---------------------------------------------------------------------------
  const patched = buildMetadataPatch({
    title: '  Corrected Title  ',
    artworkUrl: 'https://cdn.example.com/art.jpg',
  });
  eq(patched.title, 'Corrected Title', 'metadata edit trims title');
  eq(patched.artworkUrl, 'https://cdn.example.com/art.jpg', 'artwork HTTPS reference kept');

  const cleared = buildMetadataPatch({ artworkUrl: '   ' });
  eq(cleared.artworkUrl, '', 'blank artwork clears the reference');

  throws(
    () => buildMetadataPatch({ artworkUrl: 'javascript:alert(1)' }),
    'non-HTTPS artwork reference rejected outright'
  );
  throws(
    () => buildMetadataPatch({ artworkUrl: 'http://insecure.example.com/a.jpg' }),
    'plain-HTTP artwork rejected (HTTPS-only)'
  );

  throws(
    () => buildMetadataPatch({ primaryGenre: 'NOT A SLUG!' }),
    'invalid genre slug rejected'
  );

  eq(trackDecisionStatus('approve'), ModerationStatus.APPROVED, 'approve → approved');
  eq(trackDecisionStatus('reject'), ModerationStatus.REJECTED, 'reject → rejected');
  eq(trackDecisionStatus('flag'), ModerationStatus.FLAGGED, 'flag → flagged');
  eq(trackDecisionStatus('archive'), ModerationStatus.ARCHIVED, 'archive → archived (playback off)');

  // ---------------------------------------------------------------------------
  // 5. Genre deletion safety
  // ---------------------------------------------------------------------------
  eq(
    genreDeletionPlan({ slug: 'wave', referencedByTracks: false, childCount: 0 }),
    { action: 'delete', message: '' },
    'unreferenced leaf genre may be deleted'
  );
  const referenced = genreDeletionPlan({
    slug: 'phonk',
    referencedByTracks: true,
    childCount: 3,
  });
  eq(referenced.action, 'deactivate', 'referenced genre is deactivated, not deleted');
  ok(referenced.message.includes('subgenre'), 'deactivation message explains why');

  // ---------------------------------------------------------------------------
  // 6. Artist duplicate guard
  // ---------------------------------------------------------------------------
  const artists = [{ name: 'Drift King' }, { name: '  Lo-Fi Lofi  ' }];
  ok(findDuplicateArtistName('drift king', artists) !== null, 'duplicate name detected (case/space)');
  eq(findDuplicateArtistName('New Artist', artists), null, 'unique name passes');
  eq(findDuplicateArtistName('   ', artists), null, 'blank name never matches');

  // ---------------------------------------------------------------------------
  // 7. Playlist feature / archive
  // ---------------------------------------------------------------------------
  const archive = playlistArchivePlan({
    playlistId: 'pl-1',
    title: 'Bad Playlist',
    visibility: PlaylistVisibility.PUBLIC,
    reason: 'Music-only policy violation',
  });
  eq(archive.updates.visibility, PlaylistVisibility.PRIVATE, 'archive revokes public visibility');
  ok(archive.auditSummary.includes('Music-only policy violation'), 'archive summary carries reason');
  throws(
    () =>
      playlistArchivePlan({
        playlistId: 'pl-1',
        title: 'x',
        visibility: 'public',
        reason: '',
      }),
    'archive without a moderation reason throws'
  );
  const feature = playlistFeaturePlan({ playlistId: 'pl-2', title: 'Fresh Hits', featured: true });
  eq(feature.updates.isFeatured, true, 'feature plan sets isFeatured');
  ok(feature.auditSummary.startsWith('Featured'), 'feature audit summary');

  // ---------------------------------------------------------------------------
  // 8. Report resolution + filing validation
  // ---------------------------------------------------------------------------
  const plan = reportUpdatePlan({
    reportId: 'r-9',
    status: ReportStatus.RESOLVED,
    resolution: 'Genre corrected to lo-fi; creator notified.',
  });
  eq(plan.payload.status, ReportStatus.RESOLVED, 'payload carries status');
  eq(
    plan.payload.resolution,
    'Genre corrected to lo-fi; creator notified.',
    'payload carries resolution'
  );
  eq(
    plan.fallbackPayload,
    { status: ReportStatus.RESOLVED },
    'fallback payload matches pre-M6 rules (status only)'
  );
  ok(plan.auditSummary.includes('r-9'), 'audit summary references the report');

  const draft = buildReportDraft({
    trackId: 'trk-1',
    category: ReportCategory.DUPLICATE,
    details: 'Same recording already exists as trk-2.',
  });
  eq(draft.category, ReportCategory.DUPLICATE, 'duplicate category accepted');
  throws(
    () =>
      buildReportDraft({
        trackId: 'trk-1',
        category: 'nonsense' as ReportCategory,
        details: 'valid length details',
      }),
    'invalid report category rejected'
  );
  throws(
    () => buildReportDraft({ trackId: 'trk-1', category: ReportCategory.SPAM, details: 'no' }),
    'too-short report details rejected'
  );
  throws(
    () => buildReportDraft({ trackId: 'bad id!', category: ReportCategory.OTHER, details: 'valid enough' }),
    'invalid track id rejected'
  );

  // Privacy: no session → filing fails before any write (async guard).
  // (resolved later in async main — see filingRejected below)
  const unauthReport = createContentReport({
    trackId: 'trk-1',
    category: ReportCategory.OTHER,
    details: 'attempted unauthenticated report',
  });

  // ---------------------------------------------------------------------------
  // 9. Queue triage mapping
  // ---------------------------------------------------------------------------
  eq(queueStatusFor('approve'), 'approved', 'queue approve mapping');
  eq(queueStatusFor('reject'), 'rejected', 'queue reject mapping');
  eq(queueStatusFor('flag'), 'in_review', 'queue flag → in_review (flagged note)');
  eq(queueStatusFor('review'), 'in_review', 'queue review → in_review');

  // ---------------------------------------------------------------------------
  // 10. Audit log payloads (must match firestore.rules isValidAdminLog)
  // ---------------------------------------------------------------------------
  const entry = buildAdminAuditEntry(
    {
      actorId: 'admin-uid-1',
      action: 'submission_reject',
      targetCollection: 'tracks',
      targetId: 'trk-1',
      summary: 'REJECTED submission "Gaming Highlights"',
      reason: 'Gaming video — non-music.',
      changeSummary: 'moderationStatus: pending → rejected',
    },
    'log-1'
  );
  eq(entry.id, 'log-1', 'audit entry keeps its id');
  eq(entry.actorId, 'admin-uid-1', 'audit entry records the admin UID');
  eq(entry.action, 'submission_reject', 'audit entry records action type');
  eq(entry.targetCollection, 'tracks', 'audit entry records affected collection');
  eq(entry.targetId, 'trk-1', 'audit entry records affected item');
  eq(entry.reason, 'Gaming video — non-music.', 'audit entry records the reason');
  eq(
    entry.changeSummary,
    'moderationStatus: pending → rejected',
    'audit entry records previous → updated values'
  );

  const base = baseAuditEntry(entry);
  ok(!('reason' in base) && !('changeSummary' in base), 'base entry strips optional fields');
  eq(
    Object.keys(base).sort(),
    ['action', 'actorId', 'id', 'summary', 'targetCollection', 'targetId'],
    'base entry keys exactly match pre-M6 rules'
  );

  const minimal = buildAdminAuditEntry(
    {
      actorId: 'a1',
      action: 'genre_create',
      targetCollection: 'genres',
      targetId: 'wave',
      summary: 'Created genre "Wave"',
    },
    'log-2'
  );
  ok(!('reason' in minimal) && !('changeSummary' in minimal), 'optionals omitted when absent');

  const capped = buildAdminAuditEntry(
    {
      actorId: 'a1',
      action: 'x'.repeat(300),
      targetCollection: 'y'.repeat(200),
      targetId: 't1',
      summary: 's'.repeat(900),
    },
    'log-3'
  );
  eq(String(capped.action).length, 120, 'action capped at rules limit (120)');
  eq(String(capped.targetCollection).length, 64, 'targetCollection capped at rules limit (64)');
  eq(String(capped.summary).length, 500, 'summary capped at rules limit (500)');

  // ---------------------------------------------------------------------------
  // 11. Statistics formatting — never invent numbers
  // ---------------------------------------------------------------------------
  eq(formatStat(null, false), '—', 'unknown count renders as em dash');
  eq(formatStat(42, false), '42', 'exact count renders plainly');
  eq(formatStat(42, true), '≥42', 'bounded count renders as a lower bound');
  eq(EMPTY_ADMIN_STATS.approved, null, 'empty stats start unknown, not zero');

  // Privacy: await the unauthenticated filing attempt — must reject.
  let filingRejected = false;
  try {
    await unauthReport;
  } catch {
    filingRejected = true;
  }
  ok(filingRejected, 'unauthenticated report filing rejected before any write');

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log('');
  if (failures.length === 0) {
    console.log(`ADMIN TESTS OK — ${passed} passed`);
  } else {
    console.log(`ADMIN TESTS FAILED — ${passed} passed, ${failures.length} failed:`);
    for (const f of failures) console.log(`  · ${f}`);
    process.exitCode = 1;
  }
}

void main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
