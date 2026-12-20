/**
 * Deterministic mapping between provider metadata / search intents and the
 * arph0nx Firestore genre taxonomy (slugs in /genres), plus language and
 * content-type inference for discovery results.
 *
 * Rule-based only — no AI. Unknown values fall back to 'other' while the
 * original provider strings are preserved in tags so nothing is lost.
 */

import { ContentType } from '../types/models';

/**
 * Supported language filter values (Milestone 3). Firestore keeps free-text
 * `language` (≤32 chars, rules-validated) — this list is the UI vocabulary;
 * admins may type any other language code/name when correcting metadata.
 */
export const SUPPORTED_LANGUAGES = [
  'English',
  'Hindi',
  'Japanese',
  'Korean',
  'Portuguese',
  'Spanish',
  'Other',
  'Instrumental',
  'Unknown',
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/**
 * Deterministic language filter matching.
 * - exact match (case-insensitive)
 * - 'Other' matches any real language outside the supported list
 * - 'Unknown' matches only unknown/empty
 */
export function languageMatches(actual: string, filter: string): boolean {
  if (!filter) return true;
  const a = (actual ?? '').trim();
  const f = filter.trim();
  if (!f) return true;
  if (f === 'Other') {
    const normalized = a.toLowerCase();
    if (!normalized || normalized === 'unknown') return false;
    return !(SUPPORTED_LANGUAGES as readonly string[]).some(
      (l) => l !== 'Other' && l.toLowerCase() === normalized
    );
  }
  if (f === 'Unknown') return !a || a.toLowerCase() === 'unknown';
  return a.toLowerCase() === f.toLowerCase();
}

/**
 * Suggested taxonomy documents for the admin Genres tab (Milestone 3 list).
 * The taxonomy is Firestore-driven and admin-extensible — these are create
 * suggestions only; existing genres are skipped by slug.
 */
export interface GenreSuggestion {
  slug: string;
  name: string;
  parentGenre: string;
  description: string;
}

export const CORE_GENRE_SUGGESTIONS: GenreSuggestion[] = [
  // Flagship Phonk family
  { slug: 'phonk', name: 'Phonk', parentGenre: '', description: 'Flagship arph0nx genre — Memphis-rooted distorted rap production.' },
  { slug: 'drift-phonk', name: 'Drift Phonk', parentGenre: 'phonk', description: 'High-tempo phonk cut for drift and night-drive edits.' },
  { slug: 'brazilian-phonk', name: 'Brazilian Phonk', parentGenre: 'phonk', description: 'Brazilian phonk / baile funk crossover productions.' },
  { slug: 'memphis-phonk', name: 'Memphis Phonk', parentGenre: 'phonk', description: 'Classic Memphis tape-rap inspired phonk.' },
  { slug: 'aggressive-phonk', name: 'Aggressive Phonk', parentGenre: 'phonk', description: 'Heavier, distorted, high-energy phonk variants.' },
  { slug: 'atmospheric-phonk', name: 'Atmospheric Phonk', parentGenre: 'phonk', description: 'Melodic, ambient-leaning phonk with wide textures.' },
  // Additional genres
  { slug: 'hindi-songs', name: 'Hindi Songs', parentGenre: '', description: 'Hindi-language songs across film, indie, and pop scenes.' },
  { slug: 'english-songs', name: 'English Songs', parentGenre: '', description: 'English-language songs across all styles.' },
  { slug: 'hindi-lo-fi', name: 'Hindi Lo-Fi', parentGenre: 'lo-fi', description: 'Hindi lo-fi and chillwave songs.' },
  { slug: 'english-lo-fi', name: 'English Lo-Fi', parentGenre: 'lo-fi', description: 'English lo-fi and chillwave songs.' },
  { slug: 'hip-hop', name: 'Hip-Hop', parentGenre: '', description: 'Hip-hop across eras and regions.' },
  { slug: 'rap', name: 'Rap', parentGenre: 'hip-hop', description: 'Rap-forward vocal performances and mixtape cuts.' },
  { slug: 'pop', name: 'Pop', parentGenre: '', description: 'Pop songwriting and chart productions.' },
  { slug: 'rock', name: 'Rock', parentGenre: '', description: 'Rock in all its subgenres.' },
  { slug: 'indie', name: 'Indie', parentGenre: '', description: 'Independent and alternative releases.' },
  { slug: 'r-and-b', name: 'R&B', parentGenre: '', description: 'Rhythm and blues, soul, and funk-inflected music.' },
  { slug: 'electronic', name: 'Electronic', parentGenre: '', description: 'Electronic music umbrella genre.' },
  { slug: 'edm', name: 'EDM', parentGenre: 'electronic', description: 'Festival-oriented electronic dance music.' },
  { slug: 'house', name: 'House', parentGenre: 'electronic', description: 'House music and its deeper variants.' },
  { slug: 'techno', name: 'Techno', parentGenre: 'electronic', description: 'Techno and warehouse sounds.' },
  { slug: 'ambient', name: 'Ambient', parentGenre: '', description: 'Ambient, drone, and atmospheric soundscapes.' },
  { slug: 'instrumental', name: 'Instrumental', parentGenre: '', description: 'Instrumental music without lead vocals.' },
  { slug: 'classical', name: 'Classical', parentGenre: '', description: 'Classical, orchestral, and chamber music.' },
  { slug: 'other', name: 'Other', parentGenre: '', description: 'Other legitimate music genres not listed above.' },
];

/** Prettified slug → provider search text ('drift-phonk' → 'drift phonk music'). */
export function slugToQuery(slug: string): string {
  return `${slug.replace(/-/g, ' ')} music`.trim();
}

/** Map Audius `genre` strings (their taxonomy) to arph0nx slugs. */
const AUDIUS_GENRE_MAP: Array<{ match: RegExp; slug: string }> = [
  { match: /hip-?hop|rap|trap/i, slug: 'hip-hop' },
  { match: /electronic|edm|house|techno|dubstep|trance|drum|bass|future|synth|dance/i, slug: 'electronic' },
  { match: /pop/i, slug: 'pop' },
  { match: /rock|metal|punk|grunge/i, slug: 'rock' },
  { match: /r&b|soul|funk/i, slug: 'r-and-b' },
  { match: /jazz/i, slug: 'other' },
  { match: /instrumental|piano/i, slug: 'instrumental' },
  { match: /ambient|new age|soundtrack/i, slug: 'ambient' },
  { match: /classical|orchestra/i, slug: 'classical' },
  { match: /indie|alternative/i, slug: 'indie' },
  { match: /country/i, slug: 'other' },
  { match: /latin|reggaeton|dancehall/i, slug: 'other' },
  { match: /world|folk|reggae/i, slug: 'other' },
  { match: /lo-?fi|chill/i, slug: 'lo-fi' },
];

/** Search-intent presets → genre slug (+ language hint + content type). */
export interface SearchIntent {
  genreSlug: string;
  language?: string;
  contentType?: ContentType;
  /** Human label used in UI copy and queries. */
  label: string;
  /** Default provider query text. */
  query: string;
}

/**
 * Targeted discovery presets required by Milestone 2.
 * Used for YouTube targeted searches and Audius genre searches.
 */
export const DISCOVERY_PRESETS: Record<string, SearchIntent> = {
  'latest-phonk': {
    genreSlug: 'phonk',
    language: 'English',
    label: 'Latest Phonk',
    query: 'phonk music new',
  },
  'drift-phonk': {
    genreSlug: 'drift-phonk',
    language: 'English',
    label: 'Drift Phonk',
    query: 'drift phonk music',
  },
  'brazilian-phonk': {
    genreSlug: 'brazilian-phonk',
    language: 'Portuguese',
    label: 'Brazilian Phonk',
    query: 'brazilian phonk music',
  },
  'hindi-songs': {
    genreSlug: 'hindi-songs',
    language: 'Hindi',
    label: 'Hindi Songs',
    query: 'hindi songs music',
  },
  'english-songs': {
    genreSlug: 'english-songs',
    language: 'English',
    label: 'English Songs',
    query: 'english songs music',
  },
  'hindi-lo-fi': {
    genreSlug: 'hindi-lo-fi',
    language: 'Hindi',
    label: 'Hindi Lo-Fi',
    query: 'hindi lofi songs',
  },
  'english-lo-fi': {
    genreSlug: 'english-lo-fi',
    language: 'English',
    label: 'English Lo-Fi',
    query: 'english lofi songs',
  },
  'hip-hop': {
    genreSlug: 'hip-hop',
    language: 'English',
    label: 'Hip-Hop',
    query: 'hip hop music',
  },
  electronic: {
    genreSlug: 'electronic',
    language: 'Instrumental',
    label: 'Electronic Music',
    query: 'electronic music',
  },
  instrumental: {
    genreSlug: 'instrumental',
    language: 'Instrumental',
    label: 'Instrumental Music',
    query: 'instrumental music',
  },
  'anime-edits': {
    genreSlug: 'phonk',
    language: 'Instrumental',
    contentType: ContentType.ANIME_EDIT,
    label: 'Anime Music Edits',
    query: 'anime music edit phonk',
  },
  'automotive-edits': {
    genreSlug: 'drift-phonk',
    language: 'Instrumental',
    contentType: ContentType.AUTOMOTIVE_DRIFT_EDIT,
    label: 'Automotive Music Edits',
    query: 'automotive drift music edit',
  },
};

/** Map an Audius provider genre string to an arph0nx slug (never rejects music). */
export function mapAudiusGenre(providerGenre: string | undefined | null): string {
  const g = (providerGenre ?? '').trim();
  if (!g) return 'other';
  for (const { match, slug } of AUDIUS_GENRE_MAP) {
    if (match.test(g)) return slug;
  }
  return 'other';
}

/**
 * Free-text search intent → genre slug. Uses token overlap with known
 * genre words; returns '' when nothing matches (caller keeps 'other').
 */
export function mapQueryToGenre(query: string): string {
  const q = query.toLowerCase();
  if (/\b(drift|tuning|street)\b.*\bphonk\b|\bphonk\b.*\bdrift\b/.test(q)) return 'drift-phonk';
  if (/brazil|baile/.test(q) && /phonk/.test(q)) return 'brazilian-phonk';
  if (/memphis/.test(q)) return 'memphis-phonk';
  if (/phonk/.test(q)) return 'phonk';
  if (/(hindi|urdu|bollywood)/.test(q) && /(lo-?fi|lofi)/.test(q)) return 'hindi-lo-fi';
  if (/(english)/.test(q) && /(lo-?fi|lofi)/.test(q)) return 'english-lo-fi';
  if (/(lo-?fi|lofi|chill)/.test(q)) return 'lo-fi';
  if (/(hindi|urdu|bollywood)/.test(q)) return 'hindi-songs';
  if (/\brap\b/.test(q) && !/hip[-\s]?hop/.test(q)) return 'rap';
  if (/(hip[-\s]?hop|trap|drill)/.test(q)) return 'hip-hop';
  if (/\btechno\b/.test(q)) return 'techno';
  if (/\bhouse\b/.test(q)) return 'house';
  if (/\bedm\b/.test(q)) return 'edm';
  if (/(electronic|dubstep)/.test(q)) return 'electronic';
  if (/\bclassical\b|orchestral/.test(q)) return 'classical';
  if (/\bambient\b/.test(q)) return 'ambient';
  if (/\bindie\b|alternative/.test(q)) return 'indie';
  if (/\bpop\b/.test(q)) return 'pop';
  if (/(instrumental|piano)/.test(q)) return 'instrumental';
  if (/(english|english songs)/.test(q)) return 'english-songs';
  if (/(anime)/.test(q)) return 'other';
  if (/(rock|metal)/.test(q)) return 'rock';
  if (/(r&b|soul)/.test(q)) return 'r-and-b';
  return '';
}

/** Language inference from query intent (provider payloads rarely declare it). */
export function inferLanguage(query: string, fallback = 'Unknown'): string {
  const q = query.toLowerCase();
  if (/(hindi|urdu|bollywood)/.test(q)) return 'Hindi';
  if (/(tamil)/.test(q)) return 'Tamil';
  if (/(telugu)/.test(q)) return 'Telugu';
  if (/(punjabi)/.test(q)) return 'Punjabi';
  if (/(spanish|reggaeton)/.test(q)) return 'Spanish';
  if (/(portuguese|brazil|baile)/.test(q)) return 'Portuguese';
  if (/(japanese|anime|j-pop)/.test(q)) return 'Japanese';
  if (/(korean|k-pop)/.test(q)) return 'Korean';
  if (/(instrumental|beat|lo-?fi|lofi)/.test(q)) return 'Instrumental';
  if (/(english)/.test(q)) return 'English';
  return fallback;
}

/** Search intent → content type (edits vs tracks). */
export function inferContentType(
  query: string,
  hint?: ContentType
): ContentType {
  if (hint) return hint;
  const q = query.toLowerCase();
  if (/anime.*edit|edit.*anime/.test(q)) return ContentType.ANIME_EDIT;
  if (/(drift|automotive|car|engine).*edit|edit.*(drift|automotive|car)/.test(q)) {
    return ContentType.AUTOMOTIVE_DRIFT_EDIT;
  }
  if (/cinematic.*edit|edit.*cinematic/.test(q)) return ContentType.CINEMATIC_MUSIC_EDIT;
  if (/\bedit\b/.test(q)) return ContentType.MUSIC_EDIT;
  return ContentType.AUDIO_TRACK;
}

/** Split Audius comma tags into a bounded, sanitized list. */
export function splitProviderTags(raw: string | string[] | undefined | null, max = 8): string[] {
  const parts = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 32);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
      if (out.length >= max) break;
    }
  }
  return out;
}
