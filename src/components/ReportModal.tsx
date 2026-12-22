import { useState } from 'react';
import { X } from 'lucide-react';
import { createContentReport, countMyReportsForTrack, ReportCategory } from '../services/reportService';
import { REPORT_CATEGORY_LABELS, REPORT_CATEGORY_ORDER, type Track } from '../types/models';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface Props {
  track: Track;
  onClose: () => void;
}

/**
 * File a content report (Milestone 6 §10). Categories cover incorrect
 * metadata, broken playback, duplicates, non-music, copyright, unauthorized
 * media and other problems. Requires a signed-in, verified account
 * (enforced by firestore.rules); the reporterId is always the caller.
 */
export function ReportModal({ track, onClose }: Props) {
  useEscapeKey(onClose);
  const [category, setCategory] = useState<ReportCategory>(ReportCategory.WRONG_GENRE);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const existing = await countMyReportsForTrack(track.id);
      if (existing > 0) {
        throw new Error('You already reported this track — moderators are on it.');
      }
      await createContentReport({ trackId: track.id, category, details });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not file the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
        data-app-modal
      aria-modal="true"
      aria-label="Report track"
    >
      <div className="bg-[#0C0C0C] border border-[#333333] w-full max-w-md p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
              Report content
            </p>
            <p className="text-sm font-semibold text-[#F5F5F5] mt-1">
              {track.title} — {track.artistName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="p-1.5 border border-[#333333] text-[#B3B3B3] hover:text-[#F5F5F5] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {done ? (
          <div className="space-y-3">
            <p className="text-xs text-[#8FE0AC] border border-[#1E5C36] px-3 py-2.5">
              Report filed — a human moderator will review it. You can track the outcome from your
              report; nothing is automated.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                Category
              </span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ReportCategory)}
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              >
                {REPORT_CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {REPORT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                What is wrong? (required)
              </span>
              <textarea
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe the problem — e.g. wrong genre, video unavailable, not music…"
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              />
            </label>

            {error && <p className="text-[11px] text-[#FF9C9C] border border-[#5C1E1E] px-3 py-2">{error}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || details.trim().length < 4}
                onClick={() => void submit()}
                className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Filing…' : 'File report'}
              </button>
            </div>
            <p className="text-[10px] text-[#737373] leading-relaxed">
              Reports are private to you and moderators. Filing requires a verified account; one
              report per track from you.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
