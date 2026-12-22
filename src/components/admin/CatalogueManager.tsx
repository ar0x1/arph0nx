/**
 * CatalogueManager — dedicated admin catalogue interface (Milestone 3 §8).
 *
 * View approved/pending/flagged/rejected/archived tracks, search, filter by
 * provider/genre/language, edit metadata (genre/language/tags), approve,
 * reject, archive unavailable entries, scan loaded pages for identity
 * duplicates, and verify playback references against providers.
 *
 * Every mutation goes through trackService; permission is enforced by
 * firestore.rules (admin RBAC branch) — never by frontend state.
 */

import { useCallback, useEffect, useState } from 'react';
import { Pencil, ShieldCheck, Trash2, X } from 'lucide-react';
import { useApp } from '../../app/appContext';
import {
  adminDeleteTrack,
  adminUpdateTrackMetadata,
  adminUpdateTrackModeration,
  listApprovedTracks,
  listTracksByModeration,
  searchApprovedTracksPaged,
  verifyPlaybackReference,
  type CatalogueMetadataPatch,
  type PlaybackVerification,
} from '../../services/trackService';
import { scanCatalogueDuplicates, type DuplicateGroup } from '../../services/duplicateDetection';
import { SUPPORTED_LANGUAGES } from '../../providers/genreMapping';
import {
  ContentType,
  ModerationStatus,
  RightsStatus,
  type Track,
} from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, ErrorState, LoadingState } from '../ui/States';
import { CONTENT_TYPE_LABELS } from '../../types/models';
import { useEscapeKey } from '../../hooks/useEscapeKey';

type StatusFilter = 'approved' | 'pending' | 'flagged' | 'rejected' | 'archived';

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'approved', label: 'Approved (public)' },
  { value: 'pending', label: 'Pending review' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
];

const STATUS_TO_ENUM: Record<StatusFilter, ModerationStatus> = {
  approved: ModerationStatus.APPROVED,
  pending: ModerationStatus.PENDING,
  flagged: ModerationStatus.FLAGGED,
  rejected: ModerationStatus.REJECTED,
  archived: ModerationStatus.ARCHIVED,
};

interface EditState {
  track: Track;
  title: string;
  artistName: string;
  primaryGenre: string;
  language: string;
  tags: string;
  contentType: ContentType;
  artworkUrl: string;
}

interface Props {
  /** Surface action results to the Admin Console message bus. */
  notify?: (msg: string) => void;
}

export function CatalogueManager({ notify }: Props) {
  const app = useApp();

  const [status, setStatus] = useState<StatusFilter>('approved');
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [provider, setProvider] = useState('');
  const [genre, setGenre] = useState('');
  const [language, setLanguage] = useState('');

  const [items, setItems] = useState<Track[]>([]);
  const [cursor, setCursor] = useState<unknown>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [edit, setEdit] = useState<EditState | null>(null);
  useEscapeKey(() => setEdit(null));
  const [verify, setVerify] = useState<Record<string, PlaybackVerification>>({});
  const [dupGroups, setDupGroups] = useState<DuplicateGroup[] | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(text.trim()), 400);
    return () => window.clearTimeout(t);
  }, [text]);

  const load = useCallback(
    async (append = false) => {
      setLoading(true);
      setError(null);
      try {
        if (status === 'approved') {
          const opts = {
            query: debounced || undefined,
            sourceProvider: provider || undefined,
            genreSlug: genre || undefined,
            language: language || undefined,
            pageSize: 30,
            cursor: append ? cursor : null,
          };
          const res =
            debounced || provider || genre || language
              ? await searchApprovedTracksPaged(opts)
              : await listApprovedTracks(opts);
          setItems((prev) => (append ? [...prev, ...res.items] : res.items));
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        } else {
          const all = await listTracksByModeration(STATUS_TO_ENUM[status], 50);
          const needle = debounced.toLowerCase();
          const filtered = all.filter((t) => {
            if (provider && t.sourceProvider !== provider) return false;
            if (genre && t.primaryGenre !== genre && !t.genres.includes(genre)) return false;
            if (language && t.language.toLowerCase() !== language.toLowerCase()) return false;
            if (
              needle &&
              !t.title.toLowerCase().includes(needle) &&
              !t.artistName.toLowerCase().includes(needle)
            ) {
              return false;
            }
            return true;
          });
          setItems(filtered);
          setCursor(null);
          setHasMore(false);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load catalogue page.');
      } finally {
        setLoading(false);
      }
    },
    [status, debounced, provider, genre, language, cursor]
  );

  useEffect(() => {
    void load(false);
    // cursor intentionally excluded — reset pagination on filter change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, debounced, provider, genre, language]);

  const runAction = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage(done);
      notify?.(done);
      await load(false);
      app.reloadCatalog();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed.';
      setMessage(msg);
      notify?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const approve = (t: Track) =>
    runAction(
      () => adminUpdateTrackModeration(t.id, ModerationStatus.APPROVED, t.rightsStatus),
      `Approved "${t.title}".`
    );

  const reject = (t: Track) =>
    runAction(
      () => adminUpdateTrackModeration(t.id, ModerationStatus.REJECTED, t.rightsStatus),
      `Rejected "${t.title}".`
    );

  const archive = (t: Track) =>
    runAction(
      () => adminUpdateTrackModeration(t.id, ModerationStatus.ARCHIVED, t.rightsStatus),
      `Archived "${t.title}".`
    );

  const remove = (t: Track) =>
    runAction(() => adminDeleteTrack(t.id), `Deleted "${t.title}".`);

  const verifyRef = async (t: Track) => {
    setBusy(true);
    try {
      const result = await verifyPlaybackReference(t);
      setVerify((prev) => ({ ...prev, [t.id]: result }));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!edit) return;
    const patch: CatalogueMetadataPatch = {
      title: edit.title,
      artistName: edit.artistName,
      primaryGenre: edit.primaryGenre,
      language: edit.language,
      tags: edit.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      contentType: edit.contentType,
      artworkUrl: edit.artworkUrl,
    };
    // Keep genres list in sync with the chosen primary genre.
    patch.genres = [
      edit.primaryGenre,
      ...edit.track.genres.filter((g) => g !== edit.primaryGenre),
    ].slice(0, 8);

    await runAction(
      () => adminUpdateTrackMetadata(edit.track.id, patch),
      `Updated metadata for "${edit.title}".`
    );
    setEdit(null);
  };

  const runDupScan = () => {
    setDupGroups(scanCatalogueDuplicates([...app.tracks, ...items]));
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        as="h3"
        title="Catalogue manager"
        subtitle="Approved, pending, and archived entries with metadata editing, moderation, duplicate scanning, and playback-reference verification. All writes are enforced by Firestore Security Rules."
      />

      {message ? (
        <p
          role="status"
          className="text-xs text-[#F5F5F5] border border-[#404040] bg-[#141414] px-3 py-2"
        >
          {message}
        </p>
      ) : null}

      {/* ── Filters ─────────────────────────────────────────────── */}
      <div className="border border-[#262626] bg-[#0D0D0D] p-3 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
              Status
            </span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
              className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-xs px-2 py-2"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
              Provider
            </span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-xs px-2 py-2"
            >
              <option value="">All providers</option>
              <option value="audius">Audius</option>
              <option value="youtube">YouTube</option>
              <option value="creator_submission">Creator submission</option>
              <option value="arph0nx_archive">arph0nx archive</option>
              <option value="other_authorized">Other authorized</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
              Genre
            </span>
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-xs px-2 py-2"
            >
              <option value="">All genres</option>
              {app.genres.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
              Language
            </span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-xs px-2 py-2"
            >
              <option value="">All languages</option>
              {(SUPPORTED_LANGUAGES as readonly string[]).map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
              Search
            </span>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Title or artist…"
              className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-xs px-2 py-2"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runDupScan()}
            className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
          >
            Scan loaded entries for duplicates
          </button>
          <span className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
            Exact (provider, id) duplicates are always blocked server-side by the Firestore index
          </span>
        </div>

        {dupGroups ? (
          dupGroups.length === 0 ? (
            <p className="text-xs text-[#8FE0AC]">
              ✓ No normalized identity duplicates in the loaded entries.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {dupGroups.map((g) => (
                <li key={g.identity} className="text-xs border border-[#5C4A1E] bg-[#1F1A10] px-3 py-2">
                  <span className="text-[#F0C28F]">
                    ⚠ {g.tracks.length} entries share “{g.title}” by {g.artistName}
                    {g.crossProvider ? ' (cross-provider — confirm same recording)' : ''}
                  </span>
                  <span className="block font-mono text-[10px] text-[#9E9E9E] mt-1">
                    {g.tracks.map((t) => `${t.trackId} [${t.sourceProvider}:${t.externalProviderId}]`).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>

      {/* ── Rows ────────────────────────────────────────────────── */}
      {loading && items.length === 0 ? (
        <LoadingState message="Loading catalogue…" className="border-[#262626]" />
      ) : error ? (
        <ErrorState message={error} className="border-[#525252]" />
      ) : items.length === 0 ? (
        <EmptyState message="No entries match these filters." className="border-[#262626]" />
      ) : (
        <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
          {items.map((t) => {
            const v = verify[t.id];
            return (
              <div key={t.id} className="py-3 px-1 space-y-2">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#F5F5F5] truncate" title={t.title}>
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#9E9E9E] truncate mt-0.5">
                      {t.artistName} · {t.primaryGenre} · {t.language} ·{' '}
                      <span className="font-mono uppercase">{t.sourceProvider}</span>
                      {t.externalProviderId ? `:${t.externalProviderId}` : ''} ·{' '}
                      {t.moderationStatus}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                    {t.moderationStatus !== ModerationStatus.APPROVED &&
                      t.moderationStatus !== ModerationStatus.ARCHIVED && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void approve(t)}
                          title="Approve"
                          className="p-1.5 border border-[#1E5C36] text-[#8FE0AC] hover:bg-[#0F1F15] cursor-pointer disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    {t.moderationStatus === ModerationStatus.APPROVED && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void archive(t)}
                        title="Archive (unavailable / pulled)"
                        className="px-2 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[9px] uppercase cursor-pointer disabled:opacity-50"
                      >
                        Archive
                      </button>
                    )}
                    {t.moderationStatus === ModerationStatus.PENDING && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reject(t)}
                        title="Reject"
                        className="px-2 py-1.5 border border-[#5C1E1E] text-[#FF9C9C] hover:bg-[#1F0F0F] font-mono text-[9px] uppercase cursor-pointer disabled:opacity-50"
                      >
                        Reject
                      </button>
                    )}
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
                          tags: t.tags.join(', '),
                          contentType: t.contentType,
                          artworkUrl: t.artworkUrl,
                        })
                      }
                      title="Edit metadata"
                      className="p-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] cursor-pointer disabled:opacity-50"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void verifyRef(t)}
                      title="Verify playback reference"
                      className="px-2 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[9px] uppercase cursor-pointer disabled:opacity-50"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove(t)}
                      title="Delete permanently"
                      className="p-1.5 border border-[#3A3A3A] text-[#8C8C8C] hover:text-[#FF9C9C] cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {v ? (
                  <p
                    className={`text-[11px] leading-relaxed border px-2.5 py-1.5 ${
                      v.status === 'verified'
                        ? 'border-[#1E5C36] text-[#8FE0AC]'
                        : v.status === 'broken'
                          ? 'border-[#5C1E1E] text-[#FF9C9C]'
                          : 'border-[#5C4A1E] text-[#F0C28F]'
                    }`}
                  >
                    <strong className="uppercase">{v.status}</strong> — {v.detail}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {hasMore ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            className="px-5 py-2.5 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Loading…' : 'Load more'}
          </button>
        </div>
      ) : null}

      {/* ── Edit modal ──────────────────────────────────────────── */}
      {edit ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          role="dialog"
        data-app-modal
          aria-modal="true"
          aria-label="Edit track metadata"
        >
          <div className="bg-[#0C0C0C] border border-[#333333] w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#262626] px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                Edit metadata · {edit.track.id}
              </p>
              <button
                type="button"
                onClick={() => setEdit(null)}
                aria-label="Close editor"
                className="p-1.5 border border-[#333333] text-[#B3B3B3] hover:text-[#F5F5F5] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Title
                </span>
                <input
                  value={edit.title}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Artist
                </span>
                <input
                  value={edit.artistName}
                  onChange={(e) => setEdit({ ...edit, artistName: e.target.value })}
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                    Primary genre
                  </span>
                  <select
                    value={edit.primaryGenre}
                    onChange={(e) => setEdit({ ...edit, primaryGenre: e.target.value })}
                    className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                  >
                    {app.genres.map((g) => (
                      <option key={g.slug} value={g.slug}>
                        {g.name}
                      </option>
                    ))}
                    {!app.genres.some((g) => g.slug === edit.primaryGenre) ? (
                      <option value={edit.primaryGenre}>{edit.primaryGenre}</option>
                    ) : null}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                    Language
                  </span>
                  <select
                    value={edit.language}
                    onChange={(e) => setEdit({ ...edit, language: e.target.value })}
                    className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                  >
                    {(SUPPORTED_LANGUAGES as readonly string[]).map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                    {!edit.language ||
                    !(SUPPORTED_LANGUAGES as readonly string[]).includes(edit.language) ? (
                      <option value={edit.language || 'Unknown'}>{edit.language || 'Unknown'}</option>
                    ) : null}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                    Content type
                  </span>
                  <select
                    value={edit.contentType}
                    onChange={(e) =>
                      setEdit({ ...edit, contentType: e.target.value as ContentType })
                    }
                    className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                  >
                    {(Object.keys(CONTENT_TYPE_LABELS) as ContentType[]).map((ct) => (
                      <option key={ct} value={ct}>
                        {CONTENT_TYPE_LABELS[ct]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                    Tags (comma-separated)
                  </span>
                  <input
                    value={edit.tags}
                    onChange={(e) => setEdit({ ...edit, tags: e.target.value })}
                    className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Artwork reference (HTTPS URL, blank to clear)
                </span>
                <input
                  value={edit.artworkUrl}
                  onChange={(e) => setEdit({ ...edit, artworkUrl: e.target.value })}
                  placeholder="https://…"
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                />
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEdit(null)}
                  className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !edit.title.trim() || !edit.primaryGenre}
                  onClick={() => void saveEdit()}
                  className="px-4 py-2 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white cursor-pointer disabled:opacity-40"
                >
                  {busy ? 'Saving…' : 'Save changes'}
                </button>
              </div>
              <p className="text-[10px] text-[#737373] leading-relaxed">
                Writes require admin rights in Firestore Security Rules; unchanged fields keep their
                server timestamps (id, submittedBy, createdAt, discoveredAt are immutable).
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {status === 'approved' && !loading && items.length > 0 && !hasMore ? (
        <p className="font-mono text-[9px] uppercase tracking-widest text-[#737373]">
          End of loaded page · Rights status on approve: {RightsStatus.UNVERIFIED} is kept unless
          changed at import
        </p>
      ) : null}
    </div>
  );
}
