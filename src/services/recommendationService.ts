/**
 * Rule-based recommendation engine (Milestone 5) — deterministic, offline,
 * zero-cost. NO AI, NO machine learning, NO external recommendation APIs.
 *
 * Every recommendation is produced by transparent, additive scoring over
 * data the signed-in user already owns: explicit preferences, favorites,
 * listening history, and the bounded catalogue already fetched by the app.
 *
 * Formulas (see RECOMMENDATION_ENGINE.md for the full table):
 *
 *   scoreTrack = preferredGenrePrimary(30) | preferredGenreMember(18)
 *              + preferredLanguage(12) + preferredContentType(6)
 *              + favoriteArtist(20) + artistAffinity(0..8)
 *              + similarityToFavorites(0..18) + genreFrequency(0..10)
 *              + freshness(10|5) + phonkFlagship(5)
 *              + recentPlayPenalty(-25)
 *
 *   similarityScore(a,b) = genre(0..0.5) + subgenre(0..0.15)
 *                        + tags(0..0.15) + artist(0..0.15) + language(0..0.05)
 *                        → normalized to [0, 1]
 *
 * All functions are pure and unit-tested (scripts/recommendationTests.ts).
 */

import type {
  ContentType,
  Genre,
  ListeningHistoryEntry,
  Track,
} from '../types/models';

// ---------------------------------------------------------------------------
// Configurable weights (documented; adjust here — tests assert the contract)
// ---------------------------------------------------------------------------

export const RECO_WEIGHTS = {
  /** Track's PRIMARY genre is one of the user's preferred genres. */
  preferredGenrePrimary: 30,
  /** Track merely lists a preferred genre among genres[]. */
  preferredGenreMember: 18,
  /** Track language is one of the user's preferred languages. */
  preferredLanguage: 12,
  /** Track content type matches a preferred content type (device pref). */
  preferredContentType: 6,
  /** Track artist is an explicit favourite artist (or frequent favourite). */
  favoriteArtist: 20,
  /** Cap for "artist you keep returning to" affinity from history. */
  artistAffinityMax: 8,
  /** Cap for max similarity to any favourited track. */
  similarToFavoriteMax: 18,
  /** Cap for matching a frequently played genre (normalized to top genre). */
  genreFrequencyMax: 10,
  /** Catalogue entry added within the last 7 days. */
  freshness7d: 10,
  /** Catalogue entry added within the last 30 days. */
  freshness30d: 5,
  /** Small flagship boost so Phonk stays visible (product rule). */
  phonkFlagship: 5,
  /** Suppression: track was played recently — do not re-recommend it now. */
  recentPlayPenalty: -25,
} as const;

export const RECO_LIMITS = {
  /** Distinct recently-played ids considered "recent" for suppression. */
  recentWindow: 15,
  /** History entries read into signals (already bounded by historyService). */
  historySignalCap: 30,
  /** Favorite artist suggestions considered "strong". */
  artistAffinityCap: 4,
  /** Per-section track cap default. */
  sectionLimit: 6,
  /** Seeds used by the similar-music section. */
  similarSeedCap: 3,
} as const;

// ---------------------------------------------------------------------------
// Inputs / signals
// ---------------------------------------------------------------------------

export interface HistorySignalEntry {
  trackId: string;
  artistName?: string;
  primaryGenre?: string;
  sourceProvider?: string;
  progressSec?: number;
  completed?: boolean;
}

export interface TasteInput {
  /** Account preferences (Firestore, user-owned). */
  preferredGenres?: string[];
  preferredLanguages?: string[];
  /** Device preferences (localStorage — see preferenceStore). */
  subgenres?: string[];
  contentTypes?: string[];
  explicitFavoriteArtists?: string[];
  /** Favorites resolved against the loaded catalogue (full metadata). */
  favoriteTracks?: Track[];
  /** Raw favorite records (covers favourites no longer in the catalogue). */
  favoriteRecords?: Array<{
    trackId: string;
    artistName?: string;
    primaryGenre?: string;
  }>;
  history?: HistorySignalEntry[];
}

export interface TasteSignals {
  preferredGenres: Set<string>;
  preferredLanguages: Set<string>;
  preferredSubgenres: Set<string>;
  preferredContentTypes: Set<string>;
  favoriteIds: Set<string>;
  /** Artist (lowercased) → strength: pins + favorites (1) + history (+2 each). */
  artistFreq: Map<string, number>;
  /** Explicit favourite artists from device prefs. */
  favoriteArtists: Set<string>;
  /** Genre slug → strength from history (+2) and favorites (+1). */
  genreFreq: Map<string, number>;
  /** Tag → count across resolved favourite tracks. */
  tagFreq: Map<string, number>;
  /** Subgenre slug → count across resolved favourite tracks + device prefs. */
  subgenreFreq: Map<string, number>;
  /** Most-recent-first distinct played track ids (suppression window). */
  recentTrackIds: string[];
  /** Full metadata of favourites for similarity seeding. */
  favoriteSeeds: SimilarityMeta[];
  /** Most recent history entries (for Continue Listening + resume). */
  recentEntries: Array<HistorySignalEntry & { index: number }>;
}

export interface SimilarityMeta {
  artistName?: string;
  primaryGenre?: string;
  genres?: string[];
  subgenres?: string[];
  tags?: string[];
  language?: string;
}

const norm = (s: string | undefined | null): string => (s ?? '').trim().toLowerCase();

function addFreq(map: Map<string, number>, key: string, amount: number): void {
  const k = norm(key);
  if (!k) return;
  map.set(k, (map.get(k) ?? 0) + amount);
}

/**
 * Build the per-user taste signals from explicit preferences, favorites,
 * and listening history. Pure: only the passed-in user data is read — there
 * is no cross-user input anywhere in this module (privacy by construction).
 */
export function buildTasteSignals(input: TasteInput): TasteSignals {
  const preferredGenres = new Set(
    (input.preferredGenres ?? []).map((s) => norm(s)).filter(Boolean)
  );
  const preferredLanguages = new Set(
    (input.preferredLanguages ?? []).map((s) => s.trim()).filter(Boolean)
  );
  const preferredSubgenres = new Set(
    (input.subgenres ?? []).map((s) => norm(s)).filter(Boolean)
  );
  const preferredContentTypes = new Set(
    (input.contentTypes ?? []).map((s) => norm(s)).filter(Boolean)
  );

  const favoriteTracks = input.favoriteTracks ?? [];
  const favoriteRecords = input.favoriteRecords ?? [];
  const history = (input.history ?? []).slice(0, RECO_LIMITS.historySignalCap);

  const favoriteIds = new Set<string>();
  const artistFreq = new Map<string, number>();
  const genreFreq = new Map<string, number>();
  const tagFreq = new Map<string, number>();
  const subgenreFreq = new Map<string, number>();
  const favoriteArtists = new Set<string>();
  const favoriteSeeds: SimilarityMeta[] = [];

  for (const artist of input.explicitFavoriteArtists ?? []) {
    const a = norm(artist);
    if (a) {
      favoriteArtists.add(a);
      addFreq(artistFreq, a, 3); // explicit pin = strongest affinity
    }
  }

  for (const rec of favoriteRecords) {
    favoriteIds.add(rec.trackId);
    if (rec.artistName) addFreq(artistFreq, rec.artistName, 1);
    if (rec.primaryGenre) addFreq(genreFreq, rec.primaryGenre, 1);
  }

  for (const t of favoriteTracks) {
    favoriteIds.add(t.id);
    addFreq(artistFreq, t.artistName, 1);
    addFreq(genreFreq, t.primaryGenre, 1);
    for (const g of t.genres) addFreq(genreFreq, g, 1);
    for (const tag of t.tags) addFreq(tagFreq, tag, 1);
    for (const sg of t.subgenres) addFreq(subgenreFreq, sg, 1);
    favoriteSeeds.push({
      artistName: t.artistName,
      primaryGenre: t.primaryGenre,
      genres: t.genres,
      subgenres: t.subgenres,
      tags: t.tags,
      language: t.language,
    });
  }
  // Unresolved favourites still seed similarity with what we know.
  for (const rec of favoriteRecords) {
    if (favoriteSeeds.length >= RECO_LIMITS.similarSeedCap * 4) break;
    if (favoriteTracks.some((t) => t.id === rec.trackId)) continue;
    favoriteSeeds.push({
      artistName: rec.artistName,
      primaryGenre: rec.primaryGenre,
    });
  }

  const recentTrackIds: string[] = [];
  const seen = new Set<string>();
  const recentEntries: Array<HistorySignalEntry & { index: number }> = [];
  history.forEach((entry, index) => {
    if (entry.artistName) addFreq(artistFreq, entry.artistName, 2);
    if (entry.primaryGenre) addFreq(genreFreq, entry.primaryGenre, 2);
    if (entry.trackId && !seen.has(entry.trackId)) {
      seen.add(entry.trackId);
      if (recentTrackIds.length < RECO_LIMITS.recentWindow) {
        recentTrackIds.push(entry.trackId);
      }
    }
    if (recentEntries.length < RECO_LIMITS.sectionLimit * 2) {
      recentEntries.push({ ...entry, index });
    }
  });

  for (const sg of input.subgenres ?? []) addFreq(subgenreFreq, sg, 1);

  return {
    preferredGenres,
    preferredLanguages,
    preferredSubgenres,
    preferredContentTypes,
    favoriteIds,
    artistFreq,
    favoriteArtists,
    genreFreq,
    tagFreq,
    subgenreFreq,
    recentTrackIds,
    favoriteSeeds,
    recentEntries,
  };
}

// ---------------------------------------------------------------------------
// Metadata similarity (NOT audio analysis — metadata only, documented)
// ---------------------------------------------------------------------------

function jaccard(a?: string[], b?: string[]): number {
  const setA = new Set((a ?? []).map(norm).filter(Boolean));
  const setB = new Set((b ?? []).map(norm).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0; // missing metadata → 0
  let inter = 0;
  for (const v of setA) if (setB.has(v)) inter += 1;
  return inter / (setA.size + setB.size - inter);
}

/**
 * Transparent weighted metadata similarity in [0, 1]:
 *   genre (primary 0.5 / shared member 0.25) + subgenres (≤0.15)
 *   + tags (≤0.15) + same artist (0.15) + same language (0.05).
 * Compares metadata only — no audio feature analysis is performed or claimed.
 */
export function similarityScore(a: SimilarityMeta, b: SimilarityMeta): number {
  let score = 0;

  const aPrimary = norm(a.primaryGenre);
  const bPrimary = norm(b.primaryGenre);
  const aGenres = new Set((a.genres ?? []).map(norm).filter(Boolean));
  const bGenres = new Set((b.genres ?? []).map(norm).filter(Boolean));
  if (aPrimary && aPrimary === bPrimary) {
    score += 0.5;
  } else {
    const shared = [...aGenres].some((g) => bGenres.has(g)) ||
      (aPrimary && bGenres.has(aPrimary)) ||
      (bPrimary && aGenres.has(bPrimary));
    if (shared) score += 0.25;
  }

  score += Math.min(0.15, jaccard(a.subgenres, b.subgenres) * 0.15 * 2);
  score += Math.min(0.15, jaccard(a.tags, b.tags) * 0.15 * 2);

  const aArtist = norm(a.artistName);
  const bArtist = norm(b.artistName);
  if (aArtist && aArtist === bArtist) score += 0.15;

  const aLang = (a.language ?? '').trim();
  const bLang = (b.language ?? '').trim();
  if (aLang && aLang === bLang && !/^(unknown|other)?$/i.test(aLang)) score += 0.05;

  return Math.min(1, score);
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

export interface ScoredTrack {
  track: Track;
  score: number;
  reasons: string[];
}

export interface RankOptions {
  limit?: number;
  excludeIds?: Iterable<string>;
  /** Apply the recently-played suppression penalty (default true). */
  suppressRecent?: boolean;
  now?: number;
  phonkSlugs?: Iterable<string>;
}

function timestampMs(ts: unknown): number | null {
  if (ts == null) return null;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : null;
  }
  const obj = ts as { seconds?: unknown; toMillis?: () => number };
  if (typeof obj.toMillis === 'function') {
    try {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    } catch {
      return null;
    }
  }
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  return null;
}

/** Deterministic per-track score with human-readable reasons. */
export function scoreTrack(
  track: Track,
  signals: TasteSignals,
  opts: { now?: number; phonkSlugs?: Iterable<string> } = {}
): ScoredTrack {
  const now = opts.now ?? Date.now();
  const reasons: string[] = [];
  let score = 0;

  const trackGenres = new Set(
    [track.primaryGenre, ...track.genres].map(norm).filter(Boolean)
  );
  const preferredHit = [...signals.preferredGenres].some((g) => trackGenres.has(g));
  if (preferredHit) {
    if (signals.preferredGenres.has(norm(track.primaryGenre))) {
      score += RECO_WEIGHTS.preferredGenrePrimary;
      reasons.push('preferred genre (primary)');
    } else {
      score += RECO_WEIGHTS.preferredGenreMember;
      reasons.push('preferred genre');
    }
  }

  const lang = (track.language ?? '').trim();
  if (lang && signals.preferredLanguages.has(lang)) {
    score += RECO_WEIGHTS.preferredLanguage;
    reasons.push('preferred language');
  }

  if (signals.preferredContentTypes.has(norm(track.contentType))) {
    score += RECO_WEIGHTS.preferredContentType;
    reasons.push('preferred content type');
  }

  const artist = norm(track.artistName);
  if (artist && (signals.favoriteArtists.has(artist) || (signals.artistFreq.get(artist) ?? 0) >= 3)) {
    score += RECO_WEIGHTS.favoriteArtist;
    reasons.push('favourite artist');
  } else if (artist && (signals.artistFreq.get(artist) ?? 0) > 0) {
    const affinity = signals.artistFreq.get(artist) ?? 0;
    const bonus = Math.min(
      RECO_WEIGHTS.artistAffinityMax,
      Math.round((affinity / (RECO_LIMITS.artistAffinityCap * 2)) * RECO_WEIGHTS.artistAffinityMax)
    );
    if (bonus > 0) {
      score += bonus;
      reasons.push('artist you replay');
    }
  }

  if (signals.favoriteSeeds.length > 0) {
    let best = 0;
    for (const seed of signals.favoriteSeeds) {
      const sim = similarityScore(
        {
          artistName: track.artistName,
          primaryGenre: track.primaryGenre,
          genres: track.genres,
          subgenres: track.subgenres,
          tags: track.tags,
          language: track.language,
        },
        seed
      );
      if (sim > best) best = sim;
    }
    if (best > 0) {
      const bonus = Math.round(best * RECO_WEIGHTS.similarToFavoriteMax);
      if (bonus > 0) {
        score += bonus;
        reasons.push('similar to your favourites');
      }
    }
  }

  if (signals.genreFreq.size > 0) {
    let maxFreq = 0;
    for (const v of signals.genreFreq.values()) maxFreq = Math.max(maxFreq, v);
    let bestGenreBonus = 0;
    for (const g of trackGenres) {
      const freq = signals.genreFreq.get(g) ?? 0;
      if (freq > 0 && maxFreq > 0) {
        bestGenreBonus = Math.max(
          bestGenreBonus,
          Math.round((freq / maxFreq) * RECO_WEIGHTS.genreFrequencyMax)
        );
      }
    }
    if (bestGenreBonus > 0) {
      score += bestGenreBonus;
      reasons.push('genre you play often');
    }
  }

  const createdMs = timestampMs(track.createdAt);
  if (createdMs != null) {
    const ageDays = (now - createdMs) / 86_400_000;
    if (ageDays >= 0 && ageDays <= 7) {
      score += RECO_WEIGHTS.freshness7d;
      reasons.push('fresh this week');
    } else if (ageDays <= 30) {
      score += RECO_WEIGHTS.freshness30d;
      reasons.push('fresh this month');
    }
  }

  if (opts.phonkSlugs) {
    const phonk = new Set([...opts.phonkSlugs].map(norm));
    if ([...trackGenres].some((g) => phonk.has(g))) {
      score += RECO_WEIGHTS.phonkFlagship;
      reasons.push('phonk flagship');
    }
  }

  if (signals.recentTrackIds.includes(track.id)) {
    score += RECO_WEIGHTS.recentPlayPenalty;
    reasons.push('recently played (suppressed)');
  }

  return { track, score, reasons };
}

/** Rank, dedupe, suppress recent plays, and bound the result. */
export function rankTracks(
  candidates: Track[],
  signals: TasteSignals,
  opts: RankOptions = {}
): ScoredTrack[] {
  const limit = opts.limit ?? RECO_LIMITS.sectionLimit;
  const suppressRecent = opts.suppressRecent !== false;
  const exclude = new Set(opts.excludeIds ?? []);
  const phonkSlugs = opts.phonkSlugs;
  const now = opts.now;

  const seen = new Set<string>();
  const scored: ScoredTrack[] = [];
  for (const track of candidates) {
    if (!track?.id || seen.has(track.id) || exclude.has(track.id)) continue;
    seen.add(track.id);
    const item = scoreTrack(track, signals, { now, phonkSlugs });
    if (suppressRecent && signals.recentTrackIds.includes(track.id)) continue;
    scored.push(item);
  }
  scored.sort(
    (a, b) => b.score - a.score || a.track.title.localeCompare(b.track.title)
  );
  return scored.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Section builders
// ---------------------------------------------------------------------------

export interface RecoSection {
  key: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  emptyMessage: string;
  /** Continue Listening only: trackId → resume position in seconds (or null). */
  resumeById?: Map<string, number | null>;
}

export interface BuildSectionsParams {
  catalog: Track[];
  signals: TasteSignals;
  genres: Genre[];
  phonkSlugs: string[];
  limit?: number;
  now?: number;
  /** Rotation seed for "Explore Outside Your Taste" (e.g. YYYY-MM-DD). */
  seed?: string;
}

/** Stable string hash (FNV-1a) for deterministic rotation. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministically rotate a list for a given seed (same seed → same order). */
export function deterministicRotate<T>(items: T[], seed: string): T[] {
  const base = hashString(seed);
  return [...items]
    .map((item, i) => ({ item, key: (hashString(`${seed}:${i}`) ^ base) >>> 0 }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.item);
}

function overlapAny(track: Track, slugs: Set<string>): boolean {
  if (slugs.size === 0) return false;
  if (slugs.has(norm(track.primaryGenre))) return true;
  return track.genres.some((g) => slugs.has(norm(g)));
}

function subgenreOverlap(track: Track, slugs: Set<string>): boolean {
  if (slugs.size === 0) return false;
  return track.subgenres.some((sg) => slugs.has(norm(sg)));
}

/** Resume point for Continue Listening: null when not resumable. */
export function resumePointFor(entry: {
  progressSec?: number;
  completed?: boolean;
}): number | null {
  if (entry.completed) return null;
  const p = entry.progressSec ?? 0;
  return p >= 5 ? p : null;
}

/**
 * Build the personalised home sections in spec order. Empty, signal-less
 * sections are omitted (except Made for You and Phonk Picks, which always
 * render with honest fallbacks) so new users are not buried in empty rows.
 *
 * Cross-section dedupe prefers showing a different track than an earlier
 * recommendation row, but falls back to overlap rather than emitting an
 * empty row on small catalogues. Continue Listening, Fresh Discoveries and
 * Phonk Picks keep their own curation intent and may overlap. Recently
 * played tracks are suppressed in every recommendation row.
 */
export function buildPersonalizedSections(
  params: BuildSectionsParams
): RecoSection[] {
  const limit = params.limit ?? RECO_LIMITS.sectionLimit;
  const now = params.now ?? Date.now();
  const seed = params.seed ?? new Date(now).toISOString().slice(0, 10);
  const { catalog, signals } = params;
  const phonkSlugs = new Set(params.phonkSlugs.map(norm));
  const sections: RecoSection[] = [];
  const used = new Set<string>();

  const baseOpts = { limit, now, phonkSlugs };

  /** Rank a pool, preferring tracks not already shown in a reco row. */
  const takeRanked = (
    pool: Track[],
    opts: { limit: number; now: number; phonkSlugs: Set<string>; suppressRecent?: boolean }
  ): ScoredTrack[] => {
    const excluded = pool.filter((t) => !used.has(t.id));
    const first = rankTracks(excluded, signals, opts);
    if (first.length > 0) return first;
    return rankTracks(pool, signals, opts); // overlap beats an empty row
  };
  const markUsed = (tracks: Track[]) => {
    for (const t of tracks) used.add(t.id);
  };

  // 1. Made for You — always present.
  const madeForYou = takeRanked(catalog, { ...baseOpts, suppressRecent: true });
  markUsed(madeForYou.map((s) => s.track));
  sections.push({
    key: 'madeForYou',
    title: 'Made for You',
    subtitle: 'Ranked from your genres, languages, favourites and listening history',
    tracks: madeForYou.map((s) => s.track),
    emptyMessage:
      'Play or favourite a few tracks and this section will personalise itself.',
  });

  // 2. Because You Listen To…
  const becauseGenres = [...signals.genreFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([slug]) => slug)
    .filter(Boolean);
  if (becauseGenres.length > 0) {
    const slugs = new Set(becauseGenres);
    const pool = catalog.filter((t) => overlapAny(t, slugs));
    const picked = takeRanked(pool, { ...baseOpts, suppressRecent: true });
    const tracks = picked.map((s) => s.track);
    if (tracks.length > 0) {
      markUsed(tracks);
      sections.push({
        key: 'becauseYouListen',
        title: 'Because You Listen To…',
        subtitle: `More from ${becauseGenres.join(', ')} — the genres you play most`,
        tracks,
        emptyMessage: 'Play a few tracks from a genre to see more like it here.',
      });
    }
  }

  // 3. Your Favourite Genres
  if (signals.preferredGenres.size > 0) {
    const pool = catalog.filter((t) => overlapAny(t, signals.preferredGenres));
    const picked = takeRanked(pool, { ...baseOpts, suppressRecent: true });
    const tracks = picked.map((s) => s.track);
    if (tracks.length > 0) {
      markUsed(tracks);
      sections.push({
        key: 'favouriteGenres',
        title: 'Your Favourite Genres',
        subtitle: `Saved genres · ${[...signals.preferredGenres].slice(0, 4).join(', ')}`,
        tracks,
        emptyMessage: 'Set your favourite genres in Settings to fill this row.',
      });
    }
  }

  // 4. Discover Similar Music — metadata similarity to favourites.
  if (signals.favoriteSeeds.length > 0) {
    const seedIds = new Set<string>();
    for (const t of catalog) {
      const meta: SimilarityMeta = {
        artistName: t.artistName,
        primaryGenre: t.primaryGenre,
        genres: t.genres,
        subgenres: t.subgenres,
        tags: t.tags,
        language: t.language,
      };
      for (const seedMeta of signals.favoriteSeeds) {
        if (similarityScore(meta, seedMeta) >= 0.999) seedIds.add(t.id);
      }
    }
    const basePool = catalog.filter(
      (t) => !seedIds.has(t.id) && !signals.recentTrackIds.includes(t.id)
    );
    const scorePool = (pool: Track[]) =>
      pool
        .map((t) => {
          let best = 0;
          for (const seedMeta of signals.favoriteSeeds) {
            best = Math.max(
              best,
              similarityScore(
                {
                  artistName: t.artistName,
                  primaryGenre: t.primaryGenre,
                  genres: t.genres,
                  subgenres: t.subgenres,
                  tags: t.tags,
                  language: t.language,
                },
                seedMeta
              )
            );
          }
          return { track: t, sim: best };
        })
        .filter((x) => x.sim >= 0.25)
        .sort((a, b) => b.sim - a.sim || a.track.title.localeCompare(b.track.title))
        .slice(0, limit);

    let scored = scorePool(basePool.filter((t) => !used.has(t.id)));
    if (scored.length === 0) scored = scorePool(basePool);
    if (scored.length > 0) {
      markUsed(scored.map((x) => x.track));
      sections.push({
        key: 'similarMusic',
        title: 'Discover Similar Music',
        subtitle:
          'Metadata overlap with your favourites — genre, tags, artist and language (no audio analysis)',
        tracks: scored.map((x) => x.track),
        emptyMessage: 'Favourite a few tracks to unlock metadata-similar picks.',
      });
    }
  }

  // 5. Discover New Artists — not heavily heard yet, one track per artist.
  const heavyArtists = new Set<string>();
  for (const [artist, freq] of signals.artistFreq) {
    if (freq >= 3) heavyArtists.add(artist);
  }
  for (const a of signals.favoriteArtists) heavyArtists.add(a);
  {
    const pool = catalog.filter(
      (t) =>
        !heavyArtists.has(norm(t.artistName)) &&
        !signals.recentTrackIds.includes(t.id)
    );
    let ranked = rankTracks(
      pool.filter((t) => !used.has(t.id)),
      signals,
      { ...baseOpts, limit: limit * 3, suppressRecent: true }
    );
    if (ranked.length === 0) {
      ranked = rankTracks(pool, signals, {
        ...baseOpts,
        limit: limit * 3,
        suppressRecent: true,
      });
    }
    const seenArtists = new Set<string>();
    const picked: Track[] = [];
    for (const { track } of ranked) {
      const a = norm(track.artistName);
      if (seenArtists.has(a)) continue;
      seenArtists.add(a);
      picked.push(track);
      if (picked.length >= limit) break;
    }
    if (picked.length > 0) {
      markUsed(picked);
      sections.push({
        key: 'discoverArtists',
        title: 'Discover New Artists',
        subtitle: 'Artists you have not heard heavily yet',
        tracks: picked,
        emptyMessage: 'Listen a little more and new artists will appear here.',
      });
    }
  }

  // 6. Continue Listening — resolved from history, resume where supported.
  const continueTracks: Track[] = [];
  const resumeById = new Map<string, number | null>();
  for (const entry of signals.recentEntries) {
    if (continueTracks.length >= limit) break;
    const track = catalog.find((t) => t.id === entry.trackId);
    if (!track) continue; // bounded: only the already-fetched catalogue
    continueTracks.push(track);
    resumeById.set(track.id, resumePointFor(entry));
  }
  if (continueTracks.length > 0) {
    sections.push({
      key: 'continueListening',
      title: 'Continue Listening',
      subtitle: 'Pick up where you left off',
      tracks: continueTracks,
      emptyMessage: 'Nothing here yet — your recent plays will appear.',
      resumeById,
    });
  }

  // 7. Fresh Discoveries — newest approved catalogue entries.
  const freshTracks = [...catalog]
    .sort((a, b) => (timestampMs(b.createdAt) ?? 0) - (timestampMs(a.createdAt) ?? 0))
    .slice(0, limit);
  if (freshTracks.length > 0) {
    sections.push({
      key: 'freshDiscoveries',
      title: 'Fresh Discoveries',
      subtitle: 'Newest approved catalogue entries',
      tracks: freshTracks,
      emptyMessage: 'No catalogue entries yet.',
    });
  }

  // 8. Explore Outside Your Taste — zero overlap with the taste profile.
  const tasteSlugs = new Set<string>([
    ...signals.preferredGenres,
    ...signals.preferredSubgenres,
  ]);
  for (const [slug, freq] of signals.genreFreq) {
    if (freq >= 2) tasteSlugs.add(slug);
  }
  if (tasteSlugs.size > 0) {
    const basePool = catalog.filter(
      (t) =>
        !overlapAny(t, tasteSlugs) &&
        !subgenreOverlap(t, signals.preferredSubgenres) &&
        !signals.recentTrackIds.includes(t.id)
    );
    let pool = basePool.filter((t) => !used.has(t.id));
    if (pool.length === 0) pool = basePool;
    const rotated = deterministicRotate(pool, seed).slice(0, limit);
    if (rotated.length > 0) {
      markUsed(rotated);
      sections.push({
        key: 'exploreGenres',
        title: 'Explore Outside Your Taste',
        subtitle: `Beyond ${[...tasteSlugs].slice(0, 3).join(', ')} — rotates daily`,
        tracks: rotated,
        emptyMessage: 'The catalogue is all inside your usual genres right now.',
      });
    }
  }

  // 9. Phonk Picks — flagship row, always present.
  const phonkCandidates = catalog.filter((t) =>
    [t.primaryGenre, ...t.genres].map(norm).some((g) => phonkSlugs.has(g))
  );
  const phonkTracks = rankTracks(phonkCandidates, signals, {
    ...baseOpts,
    suppressRecent: true,
  }).map((s) => s.track);
  sections.push({
    key: 'phonkPicks',
    title: 'Phonk Picks',
    subtitle: 'arph0nx flagship — ranked picks from the Phonk family',
    tracks: phonkTracks,
    emptyMessage: 'No Phonk entries in the catalogue yet.',
  });

  return sections;
}
