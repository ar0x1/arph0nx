import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import {
  listContentReports,
  updateReportWithResolution,
  logAdminAction,
} from '../../services/adminService';
import { adminUpdateTrackModeration, getTrackById } from '../../services/trackService';
import { requiresReasonForReportStatus } from '../../services/adminPolicy';
import {
  CONTENT_TYPE_LABELS,
  ModerationStatus,
  REPORT_CATEGORY_LABELS,
  ReportStatus,
  type ContentReport,
  type Track,
} from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';

interface Props {
  notify?: (msg: string) => void;
}

type EnrichedReport = { report: ContentReport; track: Track | null };

/**
 * User Reports & Rights (Milestone 6 §10): triage user-filed reports with a
 * documented resolution, plus rights actions — archiving a disputed entry
 * disables public playback while the dispute is reviewed. Resolving or
 * dismissing requires a written resolution. External platform content is
 * never touched and no takedowns are claimed on providers' behalf.
 */
export function ReportsPanel({ notify }: Props) {
  const app = useApp();
  const [rows, setRows] = useState<EnrichedReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  type DraftStatus = ReportStatus | 'archive';
  const [draft, setDraft] = useState<{
    id: string;
    status: DraftStatus;
    resolution: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const reports = await listContentReports(30);
      const tracks = await Promise.all(
        reports.map((r) => getTrackById(r.trackId).catch(() => null))
      );
      setRows(reports.map((report, idx) => ({ report, track: tracks[idx] ?? null })));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runTriage = async (row: EnrichedReport, status: ReportStatus, resolution: string) => {
    if (!app.user) return;
    setBusy(true);
    try {
      const needsReason = requiresReasonForReportStatus(status);
      if (needsReason && resolution.trim().length < 4) {
        throw new Error('A resolution note is required for resolved/dismissed reports.');
      }
      await updateReportWithResolution(row.report.id, status, resolution.trim() || undefined);
      await logAdminAction({
        actorId: app.user.uid,
        action: `report_${status}`,
        targetCollection: 'reports',
        targetId: row.report.id,
        summary: `Report on ${row.report.trackId} (${REPORT_CATEGORY_LABELS[row.report.category]}) → ${status}`,
        reason: resolution.trim() || undefined,
        changeSummary: `status: ${row.report.status} → ${status}`,
      });
      notify?.(`Report marked ${status}.`);
      setDraft(null);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Report update failed.');
    } finally {
      setBusy(false);
    }
  };

  /** Rights action: archive the disputed track (disables public playback). */
  const archiveDisputed = async (row: EnrichedReport, reason: string) => {
    if (!app.user || !row.track) return;
    setBusy(true);
    try {
      if (reason.trim().length < 4) {
        throw new Error('A written reason is required to archive a disputed entry.');
      }
      await adminUpdateTrackModeration(
        row.track.id,
        ModerationStatus.ARCHIVED,
        row.track.rightsStatus
      );
      await updateReportWithResolution(
        row.report.id,
        ReportStatus.REVIEWING,
        `Disputed entry archived pending review — ${reason.trim()}`
      );
      await logAdminAction({
        actorId: app.user.uid,
        action: 'rights_archive_track',
        targetCollection: 'tracks',
        targetId: row.track.id,
        summary: `Archived disputed entry "${row.track.title}" (playback disabled publicly)`,
        reason: reason.trim(),
        changeSummary: `moderationStatus: ${row.track.moderationStatus} → archived; report ${row.report.id} → reviewing`,
      });
      notify?.('Entry archived — public playback disabled while the dispute is reviewed.');
      setDraft(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading reports…" />;

  const openCount = rows.filter((r) => r.report.status === ReportStatus.OPEN).length;

  return (
    <div className="space-y-5">
      <SectionHeader
        as="h3"
        title="User reports & rights"
        subtitle="File categories: incorrect metadata, broken playback, duplicates, non-music, copyright, unauthorized media, other. Resolutions are documented on the report and in the immutable audit log. Disputes are handled by archiving locally — arph0nx never deletes provider content or claims to process third-party takedowns."
        meta={`${rows.length} total · ${openCount} open`}
      />

      {rows.length === 0 ? (
        <EmptyState message="No content reports filed." />
      ) : (
        <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
          {rows.map((row) => {
            const { report, track } = row;
            const isDraft = draft?.id === report.id;
            return (
              <div key={report.id} className="py-4 px-1 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[#F4F0E7]">
                      {REPORT_CATEGORY_LABELS[report.category] ?? report.category}
                      <span className="ml-2 font-mono text-[10px] uppercase tracking-widest border border-[#3B3733] px-1.5 py-0.5 text-[#A7A094]">
                        {report.status}
                      </span>
                    </p>
                    <p className="text-xs text-[#A29B8F]">
                      {track ? (
                        <>
                          {track.title} · {track.artistName} · {CONTENT_TYPE_LABELS[track.contentType]}
                        </>
                      ) : (
                        <span className="font-mono">track {report.trackId}</span>
                      )}
                    </p>
                    <p className="text-[11px] text-[#A29B8F]">{report.details}</p>
                    <p className="font-mono text-[10px] text-[#7A746C]">
                      reporter {report.reporterId.slice(0, 12)}… ·{' '}
                      {String(report.createdAt ?? '').slice(0, 19)}
                    </p>
                    {report.resolution && (
                      <p className="text-[11px] text-[#8FE0AC] border border-[#1E5C36] px-2.5 py-1.5">
                        Resolution: {report.resolution}
                      </p>
                    )}
                  </div>

                  <div className="flex gap-1.5 shrink-0 flex-wrap items-start">
                    {([ReportStatus.REVIEWING, ReportStatus.RESOLVED, ReportStatus.DISMISSED] as const).map(
                      (status) => (
                        <button
                          key={status}
                          type="button"
                          disabled={busy || report.status === status}
                          onClick={() =>
                            setDraft(
                              isDraft && draft?.status === status
                                ? null
                                : { id: report.id, status, resolution: '' }
                            )
                          }
                          className="px-2.5 py-1 border border-[#3B3733] text-[10px] font-mono uppercase tracking-wider text-[#B6AFA2] hover:border-[#F4F0E7] hover:text-[#F4F0E7] disabled:opacity-40 cursor-pointer"
                        >
                          {status}
                        </button>
                      )
                    )}
                    {track && track.moderationStatus !== ModerationStatus.ARCHIVED && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setDraft(
                            isDraft && draft?.status === 'archive'
                              ? null
                              : { id: report.id, status: 'archive' as const, resolution: '' }
                          )
                        }
                        className="px-2.5 py-1 border border-[#5C4A1E] text-[#F0C28F] text-[10px] font-mono uppercase tracking-wider hover:bg-[#1F1A10] disabled:opacity-40 cursor-pointer"
                      >
                        Archive track
                      </button>
                    )}
                  </div>
                </div>

                {isDraft && draft && (
                  <div className="border border-[#48423F] bg-[#1A1817] p-3 space-y-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                        {draft.status === 'archive'
                          ? 'Reason for archiving (required)'
                          : draft.status === ReportStatus.REVIEWING
                            ? 'Review note (optional)'
                            : 'Resolution (required — visible to the reporter)'}
                      </span>
                      <textarea
                        rows={2}
                        value={draft.resolution}
                        onChange={(e) => setDraft({ ...draft, resolution: e.target.value })}
                        placeholder={
                          draft.status === 'archive'
                            ? 'e.g. Ownership disputed — archiving pending proof of license.'
                            : 'e.g. Confirmed wrong metadata — primary genre corrected to lo-fi.'
                        }
                        className="w-full bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] px-3 py-2"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || draft.resolution.trim().length < 4}
                        onClick={() => {
                          if (draft.status === 'archive') {
                            void archiveDisputed(row, draft.resolution);
                          } else {
                            void runTriage(row, draft.status, draft.resolution);
                          }
                        }}
                        className="px-4 py-1.5 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft(null)}
                        className="px-3 py-1.5 border border-[#423D39] text-[#B6AFA2] text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
