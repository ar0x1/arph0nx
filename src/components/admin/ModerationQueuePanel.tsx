import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import {
  listModerationQueue,
  updateModerationItem,
  logAdminAction,
} from '../../services/adminService';
import { getTrackById } from '../../services/trackService';
import { assertReason, queueStatusFor, type QueueTriage } from '../../services/adminPolicy';
import { CONTENT_TYPE_LABELS, type ModerationQueueItem, type Track } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';

interface Props {
  notify?: (msg: string) => void;
}

type EnrichedItem = { item: ModerationQueueItem; track: Track | null };

/**
 * Content Moderation queue (Milestone 6 §6): human review of flagged/imported
 * entries with full track metadata (bounded: ≤30 queue docs + one doc read
 * per item). Reject and flag REQUIRE a written reason — stored on the queue
 * item's notes and in the immutable audit log. No AI is involved anywhere;
 * `aiConfidence` is displayed only because legacy queue documents carry it.
 */
export function ModerationQueuePanel({ notify }: Props) {
  const app = useApp();
  const [rows, setRows] = useState<EnrichedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ id: string; triage: QueueTriage; reason: string } | null>(
    null
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listModerationQueue(30);
      const tracks = await Promise.all(
        items.map((i) => getTrackById(i.trackId).catch(() => null))
      );
      setRows(items.map((item, idx) => ({ item, track: tracks[idx] ?? null })));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runTriage = async (row: EnrichedItem, triage: QueueTriage, reason: string) => {
    if (!app.user) return;
    setBusy(true);
    try {
      const cleanReason = assertReason(triage === 'review' ? 'flag' : triage, reason);
      const status = queueStatusFor(triage);
      const notes =
        triage === 'flag'
          ? `FLAGGED for review — ${cleanReason}`
          : cleanReason
            ? cleanReason
            : row.item.notes;
      await updateModerationItem(row.item.id, status, app.user.uid, notes);
      await logAdminAction({
        actorId: app.user.uid,
        action: `queue_${triage}`,
        targetCollection: 'moderationQueue',
        targetId: row.item.id,
        summary: `${triage.toUpperCase()} queue item for track ${row.item.trackId}`,
        reason: cleanReason || undefined,
        changeSummary: `status: ${row.item.status} → ${status}`,
      });
      notify?.(`Queue item ${status}.`);
      setDraft(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Triage failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading moderation queue…" />;

  return (
    <div className="space-y-5">
      <SectionHeader
        as="h3"
        title="Content moderation queue"
        subtitle="Human review of imported and flagged entries — approve, reject (reason required), or flag for a second look. Only music-related content may be approved; there is no automated decisioning."
        meta={`${rows.length} items`}
      />

      {rows.length === 0 ? (
        <EmptyState message="No items in the human review queue." />
      ) : (
        <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
          {rows.map((row) => {
            const { item, track } = row;
            const isDraft = draft?.id === item.id;
            return (
              <div key={item.id} className="py-4 px-1 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    {track ? (
                      <>
                        <p className="text-sm font-semibold text-[#F4F0E7]">{track.title}</p>
                        <p className="text-xs text-[#A29B8F]">
                          {track.artistName} · {track.primaryGenre} · {track.language} ·{' '}
                          {CONTENT_TYPE_LABELS[track.contentType]}
                        </p>
                        <p className="text-[11px] text-[#A29B8F]">
                          <span className="font-mono uppercase">{track.sourceProvider}</span> ·
                          rights <span className="font-mono">{track.rightsStatus}</span> ·{' '}
                          {track.artworkUrl ? 'artwork ✓' : 'no artwork'}
                        </p>
                        <p className="font-mono text-[10px] text-[#7A746C] break-all">
                          {track.originalSourceUrl}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm font-mono text-[#F4F0E7]">{item.trackId}</p>
                    )}
                    <p className="text-[11px] text-[#A29B8F]">
                      Queue reason: {item.reason} · status <span className="font-mono">{item.status}</span>
                      {item.suggestedGenre ? ` · suggested: ${item.suggestedGenre}` : ''}
                    </p>
                    {item.notes && (
                      <p className="text-[11px] text-[#B6AFA2]">Notes: {item.notes}</p>
                    )}
                  </div>

                  <div className="flex gap-1.5 shrink-0 flex-wrap">
                    {(['approve', 'reject', 'flag'] as const).map((triage) => (
                      <button
                        key={triage}
                        type="button"
                        disabled={
                          busy ||
                          (triage === 'approve' && item.status === 'approved') ||
                          (triage === 'reject' && item.status === 'rejected')
                        }
                        onClick={() =>
                          setDraft(
                            isDraft && draft?.triage === triage
                              ? null
                              : { id: item.id, triage, reason: '' }
                          )
                        }
                        className={`px-2.5 py-1 border text-[10px] font-mono uppercase tracking-wider cursor-pointer disabled:opacity-40 ${
                          triage === 'approve'
                            ? 'border-[#1E5C36] text-[#8FE0AC] hover:bg-[#0F1F15]'
                            : triage === 'reject'
                              ? 'border-[#5C1E1E] text-[#FF9C9C] hover:bg-[#1F0F0F]'
                              : 'border-[#5C4A1E] text-[#F0C28F] hover:bg-[#1F1A10]'
                        }`}
                      >
                        {triage}
                      </button>
                    ))}
                  </div>
                </div>

                {isDraft && draft && (
                  <div className="border border-[#48423F] bg-[#1A1817] p-3 space-y-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                        Reason for {draft.triage}
                        {draft.triage !== 'approve' ? ' (required)' : ' (optional)'}
                      </span>
                      <textarea
                        rows={2}
                        value={draft.reason}
                        onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
                        placeholder={
                          draft.triage === 'reject'
                            ? 'e.g. Not music — podcast episode, violates music-only policy.'
                            : draft.triage === 'flag'
                              ? 'e.g. Possible duplicate of an approved entry — needs a second look.'
                              : 'Optional note for the audit log.'
                        }
                        className="w-full bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] px-3 py-2"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={
                          busy ||
                          (draft.triage !== 'approve' && draft.reason.trim().length < 4)
                        }
                        onClick={() => void runTriage(row, draft.triage, draft.reason)}
                        className="px-4 py-1.5 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                      >
                        Confirm {draft.triage}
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
