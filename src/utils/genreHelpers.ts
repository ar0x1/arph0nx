import { PHONK_GENRE_SLUGS, type Genre, type Track } from '../types/models';

/** All phonk-family slugs: core slugs plus every dynamic child of Phonk in Firestore. */
export function phonkFamilySlugs(genres: Genre[]): string[] {
  const slugs = new Set<string>(PHONK_GENRE_SLUGS);
  for (const g of genres) {
    if (g.parentGenre === 'phonk') slugs.add(g.slug);
  }
  return [...slugs];
}

/** Dynamic subgenre documents whose parent is the given slug. */
export function childGenresOf(genres: Genre[], parentSlug: string): Genre[] {
  return genres.filter((g) => g.parentGenre === parentSlug);
}

/** Track matches a genre slug either as primary genre or member of genres[]. */
export function trackInGenre(track: Track, slug: string): boolean {
  return track.primaryGenre === slug || track.genres.includes(slug);
}

/** Distinct languages present in a track set (for filter dropdowns). */
export function languagesIn(tracks: Track[]): string[] {
  return [...new Set(tracks.map((t) => t.language).filter(Boolean))].sort();
}
