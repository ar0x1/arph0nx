import type { Genre } from '../types/models';

const IMG = {
  hero: '/src/assets/images/hero_phonk_xerox_1797757503088.jpg',
  drift: '/src/assets/images/art_drift_phonk_1797757504590.jpg',
  brazil: '/src/assets/images/art_brazilian_phonk_1797757504148.jpg',
  lofi: '/src/assets/images/art_lofi_midnight_1797757503649.jpg',
  anime: '/src/assets/images/art_anime_edit_1797757502868.jpg',
  memphis: '/src/assets/images/art_memphis_phonk.jpg',
  hiphop: '/src/assets/images/art_hip_hop.jpg',
  electronic: '/src/assets/images/art_electronic.jpg',
  hindi: '/src/assets/images/art_hindi_lofi.jpg',
  cinematic: '/src/assets/images/art_cinematic.jpg',
  instrumental: '/src/assets/images/art_instrumental.jpg',
  english: '/src/assets/images/art_english_songs.jpg',
} as const;

const HEURISTICS: Array<{ match: (slug: string) => boolean; img: string }> = [
  { match: (s) => s.includes('drift'), img: IMG.drift },
  { match: (s) => s.includes('brazil'), img: IMG.brazil },
  { match: (s) => s.includes('memphis'), img: IMG.memphis },
  { match: (s) => s.includes('phonk'), img: IMG.hero },
  { match: (s) => s.includes('lo-fi') || s.includes('lofi'), img: IMG.lofi },
  { match: (s) => s.includes('hindi'), img: IMG.hindi },
  { match: (s) => s.includes('english'), img: IMG.english },
  { match: (s) => s.includes('hip-hop') || s === 'rap', img: IMG.hiphop },
  {
    match: (s) => s.includes('electronic') || s === 'edm' || s === 'house' || s === 'techno',
    img: IMG.electronic,
  },
  {
    match: (s) => s.includes('instrumental') || s === 'ambient' || s === 'classical',
    img: IMG.instrumental,
  },
  { match: (s) => s.includes('cinematic') || s.includes('edit'), img: IMG.cinematic },
];

/**
 * Genre artwork: Firestore `categoryImage` first, then a monochrome Xerox
 * heuristic for known families; empty string means halftone CSS fallback.
 */
export function genreArtwork(genre: Genre): string {
  if (genre.categoryImage) return genre.categoryImage;
  const slug = genre.slug.toLowerCase();
  for (const h of HEURISTICS) {
    if (h.match(slug)) return h.img;
  }
  if (genre.parentGenre) {
    const parent = HEURISTICS.find((h) => h.match(genre.parentGenre.toLowerCase()));
    if (parent) return parent.img;
  }
  return '';
}
