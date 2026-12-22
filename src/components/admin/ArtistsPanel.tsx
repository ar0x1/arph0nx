import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, X } from 'lucide-react';
import { useApp } from '../../app/appContext';
import { deleteArtist, listActiveArtists, upsertArtist } from '../../services/artistService';
import { logAdminAction } from '../../services/adminService';
import { findDuplicateArtistName } from '../../services/adminPolicy';
import type { Artist, Track } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';
import { useEscapeKey } from '../../hooks/useEscapeKey';

interface Props {
  notify?: (msg: string) => void;
}

interface EditState {
  artist: Artist;
  name: string;
  bio: string;
  primaryGenres: string;
  profileImage: string;
  isActive: boolean;
}

/**
 * Artist Management (Milestone 6 §8): create, edit metadata, profile image,
 * associated tracks, duplicate-name guard, activate/deactivate. Deletion is
 * reserved for unreferenced artists — catalogue corrections prefer deactivation.
 */
export function ArtistsPanel({ notify }: Props) {
  const app = useApp();
  const [artists, setArtists] = useState<Artist[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  useEscapeKey(() => setEdit(null));
  const [expanded, setExpanded] = useState<string | null>(null);

  const [aName, setAName] = useState('');
  const [aBio, setABio] = useState('');
  const [aGenres, setAGenres] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setArtists(await listActiveArtists(50));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const actor = () => app.user?.uid ?? '';

  const tracksFor = (artist: Artist): Track[] =>
    app.tracks.filter(
      (t) => t.artistId === artist.id || t.artistName.toLowerCase() === artist.name.toLowerCase()
    );

  const handleCreateArtist = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Duplicate guard: never create a second record for a known name.
      const dupe = findDuplicateArtistName(aName, artists);
      if (dupe) {
        throw new Error(
          `An artist named "${dupe.name}" already exists (${dupe.id}) — edit that record instead of creating a duplicate.`
        );
      }
      const id = `artist-${aName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40)}-${Date.now().toString(36).slice(-4)}`;
      await upsertArtist({
        id,
        name: aName,
        bio: aBio,
        primaryGenres: aGenres
          .split(',')
          .map((s) => s.trim().toLowerCase().replace(/\s+/g, '-'))
          .filter(Boolean),
      });
      await logAdminAction({
        actorId: actor(),
        action: 'artist_create',
        targetCollection: 'artists',
        targetId: id,
        summary: `Created artist "${aName}"`,
      });
      setAName('');
      setABio('');
      setAGenres('');
      notify?.(`Artist "${aName}" created.`);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not create artist.');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const before = edit.artist;
      await upsertArtist({
        id: before.id,
        name: edit.name,
        bio: edit.bio,
        profileImage: edit.profileImage,
        primaryGenres: edit.primaryGenres
          .split(',')
          .map((s) => s.trim().toLowerCase().replace(/\s+/g, '-'))
          .filter(Boolean),
        trackIds: before.trackIds,
        sourceReferences: before.sourceReferences,
        isVerified: before.isVerified,
        isActive: edit.isActive,
      });
      await logAdminAction({
        actorId: actor(),
        action: 'artist_update',
        targetCollection: 'artists',
        targetId: before.id,
        summary: `Updated artist "${edit.name}" (${before.id})`,
        changeSummary: `name: ${before.name}→${edit.name}; active: ${before.isActive}→${edit.isActive}`,
      });
      notify?.(`Updated artist "${edit.name}".`);
      setEdit(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not update artist.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArtist = async (artist: Artist) => {
    setBusy(true);
    try {
      const linked = tracksFor(artist).length;
      if (linked > 0 || artist.trackIds.length > 0) {
        throw new Error(
          `"${artist.name}" has ${Math.max(linked, artist.trackIds.length)} associated track(s). Deactivate it instead of deleting — catalogue references must keep resolving.`
        );
      }
      if (!window.confirm(`Delete unreferenced artist "${artist.name}"?`)) return;
      await deleteArtist(artist.id);
      await logAdminAction({
        actorId: actor(),
        action: 'artist_delete',
        targetCollection: 'artists',
        targetId: artist.id,
        summary: `Deleted unreferenced artist "${artist.name}"`,
      });
      notify?.(`Deleted artist "${artist.name}".`);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not delete artist.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading artists…" />;

  return (
    <div className="space-y-7">
      <form onSubmit={handleCreateArtist} className="max-w-2xl border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
        <h3 className="text-lg font-bold">Add artist</h3>
        <p className="text-[11px] text-[#9E9E9E] leading-relaxed">
          Duplicate names are refused — edit the existing record instead. Artists with associated
          tracks cannot be deleted (deactivate them instead).
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            required
            value={aName}
            onChange={(e) => setAName(e.target.value)}
            placeholder="Artist name"
            aria-label="Artist name"
            className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
          />
          <input
            value={aGenres}
            onChange={(e) => setAGenres(e.target.value)}
            placeholder="Genres (comma slugs)"
            aria-label="Artist genres"
            className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
          />
        </div>
        <textarea
          rows={3}
          value={aBio}
          onChange={(e) => setABio(e.target.value)}
          placeholder="Short bio"
          aria-label="Artist bio"
          className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
        />
        <button
          type="submit"
          disabled={busy}
          className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
        >
          Save artist
        </button>
      </form>

      <div className="space-y-3">
        <SectionHeader as="h3" title="Artist management" meta={`${artists.length} active`} />
        <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
          {artists.length === 0 ? (
            <EmptyState message="No active artists yet." />
          ) : (
            artists.map((a) => {
              const linked = tracksFor(a);
              const isOpen = expanded === a.id;
              return (
                <div key={a.id} className="py-3 px-1 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                        {a.name}
                        {a.isVerified && (
                          <span className="font-mono text-[9px] uppercase tracking-widest border border-[#333333] px-1 ml-1">
                            verified
                          </span>
                        )}
                        {!a.isActive && (
                          <span className="font-mono text-[9px] uppercase tracking-widest border border-[#5C4A1E] text-[#F0C28F] px-1 ml-1">
                            inactive
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#9E9E9E] truncate">
                        {a.primaryGenres.join(', ') || 'no genres'} · {a.trackIds.length} tracked ·{' '}
                        {linked.length} in loaded catalogue
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : a.id)}
                        className="px-2.5 py-1 border border-[#333333] text-[10px] font-mono uppercase tracking-wider text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] cursor-pointer"
                      >
                        {isOpen ? 'Hide tracks' : 'Tracks'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setEdit({
                            artist: a,
                            name: a.name,
                            bio: a.bio,
                            primaryGenres: a.primaryGenres.join(', '),
                            profileImage: a.profileImage,
                            isActive: a.isActive,
                          })
                        }
                        aria-label={`Edit artist ${a.name}`}
                        className="p-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] cursor-pointer disabled:opacity-40"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteArtist(a)}
                        aria-label={`Delete artist ${a.name}`}
                        className="p-2 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="border border-[#262626] bg-[#0D0D0D] p-3 space-y-1">
                      {linked.length === 0 ? (
                        <p className="text-[11px] text-[#737373]">
                          No tracks for this artist in the loaded catalogue page.
                        </p>
                      ) : (
                        linked.slice(0, 12).map((t) => (
                          <p key={t.id} className="text-[11px] text-[#B3B3B3] truncate">
                            <span className="font-mono text-[10px] text-[#737373]">{t.id}</span> ·{' '}
                            {t.title} · {t.primaryGenre} · {t.moderationStatus}
                          </p>
                        ))
                      )}
                      {a.bio && <p className="text-[11px] text-[#9E9E9E] pt-1.5">{a.bio}</p>}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {edit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          role="dialog"
        data-app-modal
          aria-modal="true"
          aria-label="Edit artist"
        >
          <div className="bg-[#0C0C0C] border border-[#333333] w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                Edit artist · {edit.artist.id}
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
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#737373]">Name</span>
              <input
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#737373]">Bio</span>
              <textarea
                rows={3}
                value={edit.bio}
                onChange={(e) => setEdit({ ...edit, bio: e.target.value })}
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#737373]">Primary genres (comma slugs)</span>
              <input
                value={edit.primaryGenres}
                onChange={(e) => setEdit({ ...edit, primaryGenres: e.target.value })}
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#737373]">Profile image (HTTPS URL)</span>
              <input
                value={edit.profileImage}
                onChange={(e) => setEdit({ ...edit, profileImage: e.target.value })}
                placeholder="https://…"
                className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-[#B3B3B3] cursor-pointer">
              <input
                type="checkbox"
                checked={edit.isActive}
                onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })}
                className="accent-[#F5F5F5]"
              />
              Active (visible in the public artist registry)
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEdit(null)}
                className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !edit.name.trim()}
                onClick={() => void saveEdit()}
                className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
