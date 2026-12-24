import { useCallback, useEffect, useState } from 'react';
import { Check, Flag, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../../app/appContext';
import {
  adminUpdateTrackModeration,
  listPendingTracks,
  adminUpdateTrackMetadata,
  type CatalogueMetadataPatch,
} from '../../services/trackService';
import { logAdminAction } from '../../services/adminService';
import { assertReason, canApproveTrack, trackDecisionStatus } from '../../services/adminPolicy';
import { CONTENT_TYPE_LABELS, ModerationStatus, RightsStatus, type Track } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';
import { useEscapeKey } from '../../hooks/useEscapeKey';

interface Props {
  notify?: (msg: string) => void;
}

interface ReasonDraft {
  trackId: string;
  action: 'reject' | 'flag';
  reason: string;
}

/**
 * Pending Submissions (Milestone 6 §5–6): full submission metadata, human
 * approve/reject/flag with mandatory written reasons, and metadata correction.
 * Approval additionally passes the music-only gate (canApproveTrack).
 */
export function SubmissionsPanel({ notify }: Props) {
  const app = useApp();
  const [pending, setPending] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ReasonDraft | null>(null);
  const [edit, setEdit] = useState<{ track: Track; title: string; artistName: string; primaryGenre: string; language: string } | null>(null);
  useEscapeKey(() => {
    setDraft(null);
    setEdit(null);
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPending(await listPendingTracks(30));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const actor = () => app.user?.uid ?? '';

  const runDecision = async (
    track: Track,
    action: 'approve' | 'reject' | 'flag',
    reason: string
  ) => {
    setBusy(true);
    try {
      const cleanReason = assertReason(action, reason);
      if (action === 'approve') {
        const gate = canApproveTrack({ isMusicRelated: track.isMusicRelated });
        if (!gate.allowed) throw new Error(gate.reason);
      }
      await adminUpdateTrackModeration(
        track.id,
        trackDecisionStatus(action),
        track.rightsStatus
      );
      await logAdminAction({
        actorId: actor(),
        action: `submission_${action}`,
        targetCollection: 'tracks',
        targetId: track.id,
        summary: `${action.toUpperCase()} submission "${track.title}" by ${track.artistName}`,
        reason: cleanReason || undefined,
        changeSummary: `moderationStatus: ${track.moderationStatus} → ${trackDecisionStatus(action)}`,
      });
      const msg = `${action[0].toUpperCase()}${action.slice(1)}ed "${track.title}".`;
      notify?.(msg);
      setDraft(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveCorrection = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const patch: CatalogueMetadataPatch = {
        title: edit.title,
        artistName: edit.artistName,
        primaryGenre: edit.primaryGenre,
        language: edit.language,
      };
      await adminUpdateTrackMetadata(edit.track.id, patch);
      await logAdminAction({
        actorId: actor(),
        action: 'submission_corrected',
        targetCollection: 'tracks',
        targetId: edit.track.id,
        summary: `Corrected metadata on "${edit.title}" before review`,
        changeSummary: `title/artist/genre/language edited (was "${edit.track.title}" / ${edit.track.artistName})`,
      });
      notify?.('Metadata corrected — creator can resubmit or you can approve.');
      setEdit(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Correction failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading submissions…" />;

  return (
    <div className="space-y-5">
      <SectionHeader
        as="h3"
        title="Pending submissions"
        subtitle="Creator submissions arrive pending + unverified. Only music-related content may be approved; reject/flag always require a written reason (recorded in the immutable audit log). Self-approval is impossible under the security rules."
        meta={`${pending.length} pending`}
      />

      {pending.length === 0 ? (
        <EmptyState message="No pending submissions." />
      ) : (
        <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
          {pending.map((t) => {
            const isDraft = draft?.trackId === t.id;
            return (
              <div key={t.id} className="py-4 px-1 space-y-3">
                <div className="flex flex-wrap items-start gap-4">
                  {t.artworkUrl ? (
                    <img
                      src={t.artworkUrl}
                      alt=""
                      className="w-14 h-14 object-cover border border-[#3B3733] shrink-0 grayscale"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-14 h-14 border border-[#3B3733] bg-[#1A1817] shrink-0" aria-hidden="true" />
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-[#F4F0E7]">{t.title}</p>
                    <p className="text-xs text-[#A29B8F]">
                      {t.artistName} · {t.primaryGenre} · {t.language} ·{' '}
                      {CONTENT_TYPE_LABELS[t.contentType]}
                    </p>
                    <p className="text-[11px] text-[#A29B8F]">
                      <span className="font-mono uppercase">{t.sourceProvider}</span>
                      {t.externalProviderId ? `:${t.externalProviderId}` : ''} · rights:{' '}
                      <span className="font-mono">{t.rightsStatus}</span> · permission:{' '}
                      <span className="font-mono">{t.creatorPermission}</span>
                    </p>
                    <p className="font-mono text-[10px] text-[#7A746C] break-all">
                      {t.originalSourceUrl}
                    </p>
                    <p className="font-mono text-[10px] text-[#7A746C]">
                      submitted {String(t.createdAt ?? '').slice(0, 19)} · by{' '}
                      {t.submittedBy ? `${t.submittedBy.slice(0, 12)}…` : 'unknown'}
                    </p>
                  </div>

                  <div className="flex gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision(t, 'approve', '')}
                      className="px-3.5 py-1.5 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDraft(isDraft ? null : { trackId: t.id, action: 'reject', reason: '' })}
                      className="px-3 py-1.5 border border-[#5C1E1E] text-[#FF9C9C] text-xs font-semibold hover:bg-[#1F0F0F] disabled:opacity-50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" /> Reject
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDraft(isDraft ? null : { trackId: t.id, action: 'flag', reason: '' })}
                      className="px-3 py-1.5 border border-[#5C4A1E] text-[#F0C28F] text-xs font-semibold hover:bg-[#1F1A10] disabled:opacity-50 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" /> Flag
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setEdit({
                          track: t,
                          title: t.title,
                          artistName: t.artistName,
                          primaryGenre: t.primaryGenre,
                          language: t.language,
                        })
                      }
                      className="px-3 py-1.5 border border-[#423D39] text-[#B6AFA2] text-xs font-semibold hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
                    >
                      Correct
                    </button>
                  </div>
                </div>

                {isDraft && draft && (
                  <div className="border border-[#48423F] bg-[#1A1817] p-3 space-y-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                        Reason for {draft.action} (required — recorded in the audit log)
                      </span>
                      <textarea
                        rows={2}
                        value={draft.reason}
                        onChange={(e) =>
                          setDraft({ ...draft, reason: e.target.value })
                        }
                        placeholder={
                          draft.action === 'reject'
                            ? 'e.g. Gaming video — non-music content, violates the music-only policy.'
                            : 'e.g. Rights unclear — verify the source before approval.'
                        }
                        className="w-full bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] px-3 py-2"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || draft.reason.trim().length < 4}
                        onClick={() => void runDecision(t, draft.action, draft.reason)}
                        className="px-4 py-1.5 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                      >
                        Confirm {draft.action}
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

      {/* Request-corrections shortcut: same editor, keeps submission pending. */}
      {edit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          role="dialog"
        data-app-modal
          aria-modal="true"
          aria-label="Correct submission metadata"
        >
          <div className="bg-[#111010] border border-[#3B3733] w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
              Request corrections · {edit.track.id}
            </p>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Title</span>
              <input
                value={edit.title}
                onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Artist</span>
              <input
                value={edit.artistName}
                onChange={(e) => setEdit({ ...edit, artistName: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Primary genre</span>
              <input
                value={edit.primaryGenre}
                onChange={(e) => setEdit({ ...edit, primaryGenre: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Language</span>
              <input
                value={edit.language}
                onChange={(e) => setEdit({ ...edit, language: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEdit(null)}
                className="px-4 py-2 border border-[#423D39] text-[#B6AFA2] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !edit.title.trim()}
                onClick={() => void saveCorrection()}
                className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
              >
                Save correction
              </button>
            </div>
            <p className="text-[10px] text-[#7A746C]">
              Status stays pending after a correction — approval is always a separate, explicit
              human decision.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
