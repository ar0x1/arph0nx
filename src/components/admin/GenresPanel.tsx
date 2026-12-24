import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, X } from 'lucide-react';
import { useApp } from '../../app/appContext';
import { deleteGenre, listAllGenres, upsertGenre, isGenreReferenced, countChildGenres } from '../../services/genreService';
import { CORE_GENRE_SUGGESTIONS, type GenreSuggestion } from '../../providers/genreMapping';
import { genreDeletionPlan } from '../../services/adminPolicy';
import { logAdminAction } from '../../services/adminService';
import type { Genre } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';
import { useEscapeKey } from '../../hooks/useEscapeKey';

interface Props {
  notify?: (msg: string) => void;
}

interface EditState {
  genre: Genre;
  name: string;
  description: string;
  parentGenre: string;
  categoryImage: string;
  sortOrder: number;
  isFeatured: boolean;
  isActive: boolean;
}

/**
 * Genre Management (Milestone 6 §7): create/edit/subgenres, featured flag,
 * display order, artwork, activate/deactivate. Deletion is guarded —
 * referenced genres or genres with children are deactivated instead
 * (safe migration, existing track assignments keep resolving).
 */
export function GenresPanel({ notify }: Props) {
  const app = useApp();
  const [allGenres, setAllGenres] = useState<Genre[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  useEscapeKey(() => setEdit(null));

  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gParent, setGParent] = useState('');
  const [gFeatured, setGFeatured] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAllGenres(await listAllGenres(100));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const actor = () => app.user?.uid ?? '';

  const createSuggestedGenre = async (sg: GenreSuggestion) => {
    setBusy(true);
    try {
      await upsertGenre({
        slug: sg.slug,
        name: sg.name,
        description: sg.description,
        parentGenre: sg.parentGenre,
        isFeatured: false,
      });
      await logAdminAction({
        actorId: actor(),
        action: 'genre_create',
        targetCollection: 'genres',
        targetId: sg.slug,
        summary: `Created suggested genre "${sg.name}" (${sg.slug})`,
      });
      notify?.(`Created genre "${sg.name}".`);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Genre creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGenre = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await upsertGenre({
        name: gName,
        description: gDesc,
        parentGenre: gParent,
        isFeatured: gFeatured,
        isActive: true,
        sortOrder: 50,
      });
      setGName('');
      setGDesc('');
      setGParent('');
      setGFeatured(false);
      await logAdminAction({
        actorId: actor(),
        action: 'genre_create',
        targetCollection: 'genres',
        targetId: created.slug,
        summary: `Created genre "${created.name}" (${created.slug})`,
      });
      notify?.(`Added genre "${created.name}".`);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not add genre.');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const before = edit.genre;
      await upsertGenre({
        slug: before.slug,
        name: edit.name,
        description: edit.description,
        parentGenre: edit.parentGenre,
        categoryImage: edit.categoryImage,
        isFeatured: edit.isFeatured,
        isActive: edit.isActive,
        sortOrder: edit.sortOrder,
      });
      await logAdminAction({
        actorId: actor(),
        action: 'genre_update',
        targetCollection: 'genres',
        targetId: before.slug,
        summary: `Updated genre "${edit.name}" (${before.slug})`,
        changeSummary: `featured: ${before.isFeatured}→${edit.isFeatured}; active: ${before.isActive}→${edit.isActive}; order: ${before.sortOrder}→${edit.sortOrder}`,
      });
      notify?.(`Updated genre "${edit.name}".`);
      setEdit(null);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not update genre.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGenre = async (genre: Genre) => {
    setBusy(true);
    try {
      const [referenced, childCount] = await Promise.all([
        isGenreReferenced(genre.slug),
        countChildGenres(genre.slug),
      ]);
      const plan = genreDeletionPlan({
        slug: genre.slug,
        referencedByTracks: referenced,
        childCount,
      });
      if (plan.action === 'deactivate') {
        await upsertGenre({
          slug: genre.slug,
          name: genre.name,
          description: genre.description,
          parentGenre: genre.parentGenre,
          categoryImage: genre.categoryImage,
          isFeatured: genre.isFeatured,
          isActive: false,
          sortOrder: genre.sortOrder ?? 100,
        });
        await logAdminAction({
          actorId: actor(),
          action: 'genre_deactivate',
          targetCollection: 'genres',
          targetId: genre.slug,
          summary: `Deactivated referenced genre "${genre.name}" instead of deleting`,
          reason: plan.message,
          changeSummary: 'isActive: true → false',
        });
        notify?.(plan.message);
        await load();
        await app.reloadCatalog();
        return;
      }
      if (!window.confirm(`Delete genre "${genre.name}"? This cannot be undone.`)) return;
      await deleteGenre(genre.slug);
      await logAdminAction({
        actorId: actor(),
        action: 'genre_delete',
        targetCollection: 'genres',
        targetId: genre.slug,
        summary: `Deleted unreferenced genre "${genre.name}" (${genre.slug})`,
      });
      notify?.(`Deleted genre "${genre.name}".`);
      await load();
      await app.reloadCatalog();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Could not update genre.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading genres…" />;

  const existing = new Set(allGenres.map((g) => g.slug));
  const missing = CORE_GENRE_SUGGESTIONS.filter((sg) => !existing.has(sg.slug));

  return (
    <div className="space-y-7">
      {missing.length > 0 ? (
        <div className="border border-[#2F2A26] bg-[#141312] p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-[#F4F0E7]">
              Suggested taxonomy ({missing.length} missing)
            </h3>
            <p className="text-[11px] text-[#A29B8F] mt-1 leading-relaxed">
              Milestone 3 genre list — flagship Phonk family plus additional legitimate music
              genres. Click to create a Firestore genre document (existing genres are never
              overwritten). All genres get equal product support — Phonk is the flagship, never a
              restriction.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {missing.map((sg) => (
              <button
                key={sg.slug}
                type="button"
                disabled={busy}
                title={sg.description}
                onClick={() => void createSuggestedGenre(sg)}
                className="px-2.5 py-1.5 border border-[#3B3733] text-[11px] text-[#B6AFA2] hover:border-[#F4F0E7] hover:text-[#F4F0E7] font-mono uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                + {sg.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-[#8FE0AC]">
          ✓ All Milestone 3 suggested genres exist in the taxonomy.
        </p>
      )}

      <form onSubmit={handleCreateGenre} className="max-w-2xl border border-[#2F2A26] bg-[#141312] p-6 space-y-4">
        <h3 className="text-lg font-bold">Add dynamic genre</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            required
            value={gName}
            onChange={(e) => setGName(e.target.value)}
            placeholder="Genre name (e.g. Wave)"
            aria-label="Genre name"
            className="px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
          />
          <input
            value={gParent}
            onChange={(e) => setGParent(e.target.value)}
            placeholder="Parent slug (optional — makes it a subgenre)"
            aria-label="Parent genre slug"
            className="px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
          />
        </div>
        <input
          required
          value={gDesc}
          onChange={(e) => setGDesc(e.target.value)}
          placeholder="Short description"
          aria-label="Genre description"
          className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
        />
        <label className="flex items-center gap-2 text-xs text-[#B6AFA2] cursor-pointer">
          <input
            type="checkbox"
            checked={gFeatured}
            onChange={(e) => setGFeatured(e.target.checked)}
            className="accent-[#F4F0E7]"
          />
          Mark as featured genre
        </label>
        <button
          type="submit"
          disabled={busy}
          className="px-5 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
        >
          Save genre to Firestore
        </button>
      </form>

      <div className="space-y-3">
        <SectionHeader as="h3" title="Genre management" meta={`${allGenres.length} documents`} />
        <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
          {allGenres.length === 0 ? (
            <EmptyState message="No genre documents yet." />
          ) : (
            allGenres.map((g) => (
              <div key={g.id} className="py-3 px-1 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F4F0E7]">
                    {g.name} <span className="font-mono text-[10px] text-[#7A746C]">{g.slug}</span>
                    {g.isFeatured && (
                      <span className="font-mono text-[9px] uppercase tracking-widest border border-[#3B3733] px-1 ml-1.5">
                        featured
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-[#A29B8F] truncate max-w-md">
                    {g.description}
                    {g.parentGenre ? ` · parent: ${g.parentGenre}` : ''} · order{' '}
                    {g.sortOrder ?? 100}
                  </p>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setEdit({
                        genre: g,
                        name: g.name,
                        description: g.description,
                        parentGenre: g.parentGenre,
                        categoryImage: g.categoryImage,
                        sortOrder: g.sortOrder ?? 100,
                        isFeatured: g.isFeatured,
                        isActive: g.isActive,
                      })
                    }
                    aria-label={`Edit genre ${g.name}`}
                    className="p-1.5 border border-[#423D39] text-[#B6AFA2] hover:text-[#F4F0E7] cursor-pointer disabled:opacity-40"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleDeleteGenre(g).then(() => undefined)
                    }
                    aria-label={`Delete or deactivate genre ${g.name}`}
                    className="p-1.5 text-[#908981] hover:text-[#F4F0E7] cursor-pointer disabled:opacity-40"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {edit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          role="dialog"
        data-app-modal
          aria-modal="true"
          aria-label="Edit genre"
        >
          <div className="bg-[#111010] border border-[#3B3733] w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#A7A094]">
                Edit genre · {edit.genre.slug}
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
              <span className="font-mono text-[10px] text-[#7A746C]">Name</span>
              <input
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Description</span>
              <textarea
                rows={2}
                value={edit.description}
                onChange={(e) => setEdit({ ...edit, description: e.target.value })}
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[#7A746C]">Parent slug (subgenre)</span>
                <input
                  value={edit.parentGenre}
                  onChange={(e) => setEdit({ ...edit, parentGenre: e.target.value })}
                  placeholder="none"
                  className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[#7A746C]">Display order</span>
                <input
                  type="number"
                  value={edit.sortOrder}
                  onChange={(e) => setEdit({ ...edit, sortOrder: Number(e.target.value) })}
                  className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[#7A746C]">Artwork URL (HTTPS)</span>
              <input
                value={edit.categoryImage}
                onChange={(e) => setEdit({ ...edit, categoryImage: e.target.value })}
                placeholder="https://…"
                className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2"
              />
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-xs text-[#B6AFA2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={edit.isFeatured}
                  onChange={(e) => setEdit({ ...edit, isFeatured: e.target.checked })}
                  className="accent-[#F4F0E7]"
                />
                Featured
              </label>
              <label className="flex items-center gap-2 text-xs text-[#B6AFA2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={edit.isActive}
                  onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })}
                  className="accent-[#F4F0E7]"
                />
                Active
              </label>
            </div>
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
                disabled={busy || !edit.name.trim()}
                onClick={() => void saveEdit()}
                className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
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
