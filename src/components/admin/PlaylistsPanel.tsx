import { useCallback, useEffect, useState } from 'react';
import { Star, X } from 'lucide-react';
import { useApp } from '../../app/appContext';
import {
  adminArchivePlaylist,
  adminListPlaylists,
  adminSetPlaylistFeatured,
  adminUpdatePlaylist,
} from '../../services/playlistService';
import { logAdminAction } from '../../services/adminService';
import { assertReason, playlistArchivePlan, playlistFeaturePlan } from '../../services/adminPolicy';
import { PlaylistVisibility, type Playlist } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';
import { useEscapeKey } from '../../hooks/useEscapeKey';

interface Props {
  notify?: (msg: string) => void;
}

/**
 * Playlist Management (Milestone 6 §9): public playlists with feature,
 * official edit, and archive controls. Private user playlists are listed
 * read-only for moderation purposes and can only be archived with an
 * explicit, documented reason (adminPolicy enforces it; rules enforce RBAC).
 */
export function PlaylistsPanel({ notify }: Props) {
  const app = useApp();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'public' | 'featured' | 'private'>('all');
  const [archiveDraft, setArchiveDraft] = useState<{ id: string; reason: string } | null>(null);
  const [edit, setEdit] = useState<{ playlist: Playlist; title: string; description: string } | null>(
    null
  );
  useEscapeKey(() => {
    setEdit(null);
    setArchiveDraft(null);
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPlaylists(await adminListPlaylists(30));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const actor = () => app.user?.uid ?? '';

  const toggleFeature = async (p: Playlist) => {
    setBusy(true);
    try {
      const plan = playlistFeaturePlan({
        playlistId: p.playlistId,
        title: p.title,
        featured: !p.isFeatured,
      });
      await adminSetPlaylistFeatured(p.playlistId, !p.isFeatured);
      await logAdminAction({
        actorId: actor(),
        action: p.isFeatured ? 'playlist_unfeature' : 'playlist_feature',
        targetCollection: 'playlists',
        targetId: p.playlistId,
        summary: plan.auditSummary,
        changeSummary: `isFeatured: ${Boolean(p.isFeatured)} → ${!p.isFeatured}`,
      });
      notify?.(plan.auditSummary);
      await load();
    } catch (err) {
      notify?.(
        err instanceof Error
          ? `${err.message} — if the deployed firestore.rules predate Milestone 6, redeploy them to enable the feature flag.`
          : 'Feature toggle failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const runArchive = async (p: Playlist, reason: string) => {
    setBusy(true);
    try {
      const plan = playlistArchivePlan({
        playlistId: p.playlistId,
        title: p.title,
        visibility: p.visibility,
        reason,
      });
      await adminArchivePlaylist(p.playlistId);
      await logAdminAction({
        actorId: actor(),
        action: 'playlist_archive',
        targetCollection: 'playlists',
        targetId: p.playlistId,
        summary: plan.auditSummary,
        reason: assertReason('playlist_archive', reason),
        changeSummary: `visibility: ${p.visibility} → private`,
      });
      notify?.(`Archived "${p.title}" — data preserved, publicly hidden.`);
      setArchiveDraft(null);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      await adminUpdatePlaylist(edit.playlist.playlistId, {
        title: edit.title,
        description: edit.description,
      });
      await logAdminAction({
        actorId: actor(),
        action: 'playlist_update',
        targetCollection: 'playlists',
        targetId: edit.playlist.playlistId,
        summary: `Edited official playlist "${edit.title}"`,
        changeSummary: `title: "${edit.playlist.title}"→"${edit.title}"`,
      });
      notify?.(`Updated "${edit.title}".`);
      setEdit(null);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Playlist update failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading playlists…" />;

  const visible = playlists.filter((p) => {
    if (filter === 'public') return p.visibility === PlaylistVisibility.PUBLIC;
    if (filter === 'private') return p.visibility === PlaylistVisibility.PRIVATE;
    if (filter === 'featured') return Boolean(p.isFeatured);
    return true;
  });

  return (
    <div className="space-y-5">
      <SectionHeader
        as="h3"
        title="Playlist management"
        subtitle="Feature curated playlists, edit official entries, and archive inappropriate ones (archive = visibility→private, data preserved). Private user playlists are moderation-only: archiving one always requires a documented reason. Playlists are never deleted from here."
        meta={`${playlists.length} loaded`}
      />

      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Playlist filters">
        {(['all', 'public', 'featured', 'private'] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 text-[10px] font-mono uppercase tracking-widest cursor-pointer ${
              filter === f
                ? 'bg-[#F4F0E7] text-[#0C0B0A]'
                : 'border border-[#3B3733] text-[#A7A094] hover:text-[#F4F0E7]'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyState message="No playlists match this filter." />
      ) : (
        <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
          {visible.map((p) => {
            const isDraft = archiveDraft?.id === p.playlistId;
            return (
              <div key={p.playlistId} className="py-3.5 px-1 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-[#F4F0E7]">
                      {p.title}
                      {p.isFeatured && (
                        <span className="font-mono text-[9px] uppercase tracking-widest border border-[#3B3733] px-1 ml-1.5">
                          featured
                        </span>
                      )}
                      <span className="font-mono text-[9px] uppercase tracking-widest border border-[#3B3733] px-1 ml-1.5 text-[#A7A094]">
                        {p.visibility}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#A29B8F] truncate max-w-xl">
                      {p.description || 'No description.'}
                    </p>
                    <p className="font-mono text-[10px] text-[#7A746C]">
                      {p.playlistId} · {p.trackIds.length} tracks · owner{' '}
                      {p.userId.slice(0, 12)}…
                    </p>
                  </div>

                  <div className="flex gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleFeature(p)}
                      title={p.isFeatured ? 'Unfeature' : 'Feature on Discover'}
                      className={`px-2.5 py-1 border text-[10px] font-mono uppercase tracking-wider cursor-pointer disabled:opacity-40 flex items-center gap-1 ${
                        p.isFeatured
                          ? 'border-[#F4F0E7] text-[#F4F0E7]'
                          : 'border-[#3B3733] text-[#B6AFA2] hover:border-[#F4F0E7]'
                      }`}
                    >
                      <Star className="w-3 h-3" aria-hidden="true" />
                      {p.isFeatured ? 'Unfeature' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setEdit({ playlist: p, title: p.title, description: p.description })
                      }
                      className="px-2.5 py-1 border border-[#3B3733] text-[10px] font-mono uppercase tracking-wider text-[#B6AFA2] hover:border-[#F4F0E7] cursor-pointer disabled:opacity-40"
                    >
                      Edit
                    </button>
                    {p.visibility !== PlaylistVisibility.PRIVATE && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setArchiveDraft(
                            isDraft ? null : { id: p.playlistId, reason: '' }
                          )
                        }
                        className="px-2.5 py-1 border border-[#5C4A1E] text-[10px] font-mono uppercase tracking-wider text-[#F0C28F] hover:bg-[#1F1A10] cursor-pointer disabled:opacity-40"
                      >
                        Archive
                      </button>
                    )}
                  </div>
                </div>

                {isDraft && archiveDraft && (
                  <div className="border border-[#48423F] bg-[#1A1817] p-3 space-y-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                        Moderation reason for archiving (required — audit-logged)
                      </span>
                      <textarea
                        rows={2}
                        value={archiveDraft.reason}
                        onChange={(e) =>
                          setArchiveDraft({ ...archiveDraft, reason: e.target.value })
                        }
                        placeholder="e.g. Inappropriate content for the platform — music-only policy violation."
                        className="w-full bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] px-3 py-2"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || archiveDraft.reason.trim().length < 4}
                        onClick={() => void runArchive(p, archiveDraft.reason)}
                        className="px-4 py-1.5 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                      >
                        Confirm archive
                      </button>
                      <button
                        type="button"
                        onClick={() => setArchiveDraft(null)}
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

      {edit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          role="dialog"
        data-app-modal
          aria-modal="true"
          aria-label="Edit playlist"
        >
          <div className="bg-[#111010] border border-[#3B3733] w-full max-w-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                Edit playlist · {edit.playlist.playlistId}
              </p>
              <button
                type="button"
                onClick={() => setEdit(null)}
                aria-label="Close editor"
                className="p-1.5 border border-[#3B3733] text-[#B6AFA2] hover:text-[#F4F0E7] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Title</span>
              <input
                value={edit.title}
                onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Description</span>
              <textarea
                rows={3}
                value={edit.description}
                onChange={(e) => setEdit({ ...edit, description: e.target.value })}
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
                onClick={() => void saveEdit()}
                className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
