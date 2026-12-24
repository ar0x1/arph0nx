import { useMemo, useState } from 'react';
import { Search as SearchIcon, Star } from 'lucide-react';
import { useApp } from '../app/appContext';
import { childGenresOf, trackInGenre } from '../utils/genreHelpers';
import { genreArtwork } from '../utils/genreArtwork';
import type { Genre } from '../types/models';
import { SectionHeader } from '../components/ui/SectionHeader';
import { Chip } from '../components/ui/Chip';
import { EmptyState, LoadingState } from '../components/ui/States';

function GenreCard({ genre, count, onOpen }: { genre: Genre; count: number; onOpen: () => void }) {
  const app = useApp();
  const artwork = genreArtwork(genre);
  const children = childGenresOf(app.genres, genre.slug);

  return (
    <article className="border-r border-b border-[#2F2A26] bg-[#111010] hover:bg-[#181716] transition-colors flex flex-col">
      <button
        type="button"
        onClick={onOpen}
        className="text-left flex flex-col h-full cursor-pointer"
        aria-label={`Browse ${genre.name}`}
      >
        <div className="relative aspect-[16/10] overflow-hidden border-b border-[#2F2A26] bg-[#1A1817]">
          {artwork ? (
            <img
              src={artwork}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-full h-full halftone-dots" aria-hidden="true" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0C0B0A]/70 to-transparent" />
          <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between gap-2">
            <h3 className="text-lg font-bold text-[#F4F0E7] truncate">{genre.name}</h3>
            {genre.isFeatured && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 bg-[#F4F0E7] text-[#0C0B0A] font-mono text-[9px] uppercase tracking-widest shrink-0">
                <Star className="w-3 h-3 fill-current" aria-hidden="true" /> Feat
              </span>
            )}
          </div>
        </div>

        <div className="p-4 space-y-2 flex-1 flex flex-col">
          <p className="text-xs text-[#A29B8F] leading-relaxed line-clamp-3">{genre.description}</p>
          <div className="flex flex-wrap gap-1 mt-auto pt-1">
            {children.slice(0, 4).map((c) => (
              <span
                key={c.id}
                className="px-1.5 py-0.5 border border-[#3B3733] text-[9px] font-mono uppercase tracking-wider text-[#908981]"
              >
                {c.name}
              </span>
            ))}
            {children.length > 4 && (
              <span className="px-1.5 py-0.5 text-[9px] font-mono text-[#7A746C]">
                +{children.length - 4}
              </span>
            )}
          </div>
          <p className="font-mono text-[10px] text-[#7A746C] tabular-nums pt-1">
            {count} track{count === 1 ? '' : 's'} in loaded catalogue
            {genre.parentGenre ? ` · subgenre of ${genre.parentGenre}` : ''}
          </p>
        </div>
      </button>
    </article>
  );
}

export function GenresView() {
  const app = useApp();
  const [needle, setNeedle] = useState('');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [scope, setScope] = useState<'all' | 'top' | 'sub'>('all');

  const visibleGenres = useMemo(() => {
    const q = needle.trim().toLowerCase();
    return app.genres.filter((g) => {
      if (featuredOnly && !g.isFeatured) return false;
      if (scope === 'top' && g.parentGenre) return false;
      if (scope === 'sub' && !g.parentGenre) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q)
      );
    });
  }, [app.genres, needle, featuredOnly, scope]);

  const countFor = (genre: Genre) =>
    app.tracks.filter((t) => trackInGenre(t, genre.slug)).length;

  const openGenre = (slug: string) => {
    app.setPendingSearchGenre(slug);
    app.navigate('search');
  };

  return (
    <div className="space-y-7">
      <div className="border-b border-[#2F2A26] pb-5 space-y-4">
        <SectionHeader
          title="Genre Explorer"
          subtitle="Dynamic taxonomy stored in Firestore — artwork, descriptions, subgenres, and loaded track counts. Administrators can add categories without code changes. Opening a genre searches the catalogue plus live Audius and YouTube provider results."
          meta={`${app.genres.length} active`}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center border border-[#37322F] bg-[#141312] px-3 py-1.5 w-full sm:w-64">
            <SearchIcon className="w-3.5 h-3.5 text-[#908981] mr-2 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={needle}
              onChange={(e) => setNeedle(e.target.value)}
              placeholder="Filter genres…"
              aria-label="Filter genres by name"
              className="w-full bg-transparent text-xs text-[#F4F0E7] placeholder:text-[#7A746C] focus:outline-none"
            />
          </div>

          <Chip label="All scopes" active={scope === 'all'} onClick={() => setScope('all')} />
          <Chip label="Top-level" active={scope === 'top'} onClick={() => setScope('top')} />
          <Chip label="Subgenres" active={scope === 'sub'} onClick={() => setScope('sub')} />
          <Chip
            label="Featured only"
            active={featuredOnly}
            onClick={() => setFeaturedOnly((v) => !v)}
          />
        </div>
      </div>

      {app.loadingCatalog && app.genres.length === 0 ? (
        <LoadingState message="Loading genre taxonomy…" />
      ) : app.genres.length === 0 ? (
        <EmptyState message="No genre documents found yet in Firestore. Administrators can seed the 23 starter categories from Settings or Admin." />
      ) : visibleGenres.length === 0 ? (
        <EmptyState
          message="No genres match the current filter."
          action={
            <button
              type="button"
              onClick={() => {
                setNeedle('');
                setFeaturedOnly(false);
                setScope('all');
              }}
              className="px-4 py-2 border border-[#F4F0E7] text-[#F4F0E7] text-xs font-semibold hover:bg-[#F4F0E7] hover:text-[#0C0B0A] cursor-pointer"
            >
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#2F2A26]">
          {visibleGenres.map((g) => (
            <GenreCard key={g.id} genre={g} count={countFor(g)} onOpen={() => openGenre(g.slug)} />
          ))}
        </div>
      )}
    </div>
  );
}
