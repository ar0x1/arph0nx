/**
 * Milestone 5 recommendation engine test suite — deterministic, offline.
 *
 *   npm run test:recommendations   (tsx scripts/recommendationTests.ts)
 *
 * Covers (per acceptance criteria):
 *   1. Preference-based ranking (exact weight arithmetic)
 *   2. Genre + language matching
 *   3. Favorite-based discovery (artist pins, similarity seeds)
 *   4. Listening-history-based discovery (frequencies, suppression)
 *   5. Duplicate suppression (recently played + cross-section dedupe)
 *   6. Similar music scoring (transparent weighted formula)
 *   7. Guest / new-user fallback (no fake personalisation, no crashes)
 *   8. User data privacy (signals built only from passed-in user data)
 *   9. Device preference sanitisation (preferenceStore)
 *  10. Resume gating for Continue Listening
 *
 * No network, no Firestore, no AI.
 */

const store = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as unknown as { window?: unknown }).window = {
  localStorage: undefined as unknown,
};
try {
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageShim,
    configurable: true,
  });
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: localStorageShim,
  };
} catch {
  (globalThis as unknown as { localStorage?: unknown }).localStorage = localStorageShim;
}

import {
  RECO_WEIGHTS,
  buildPersonalizedSections,
  buildTasteSignals,
  deterministicRotate,
  hashString,
  rankTracks,
  resumePointFor,
  scoreTrack,
  similarityScore,
  type TasteInput,
} from '../src/services/recommendationService';
import {
  DEFAULT_RECO_PREFS,
  RECO_PREFS_LIMITS,
  loadRecoPrefs,
  sanitizeRecoPrefs,
  saveRecoPrefs,
} from '../src/services/preferenceStore';
import {
  ContentType,
  CreatorPermission,
  ModerationStatus,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type Genre,
  type Track,
} from '../src/types/models';

let passed = 0;
const failures: string[] = [];

function ok(cond: unknown, label: string): void {
  if (cond) passed += 1;
  else failures.push(label);
}

function near(actual: number, expected: number, label: string): void {
  if (Number.isFinite(actual) && Math.abs(actual - expected) < 1e-9) passed += 1;
  else failures.push(`${label} — expected ≈${expected}, got ${actual}`);
}

function eq(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else {
    failures.push(
      `${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function makeTrack(partial: Partial<Track> = {}): Track {
  return {
    id: 'trk-1',
    title: 'Test Track',
    artistId: 'art-1',
    artistName: 'Test Artist',
    albumId: '',
    artworkUrl: '',
    durationSec: 180,
    genres: ['phonk'],
    primaryGenre: 'phonk',
    subgenres: [],
    language: 'English',
    tags: [],
    contentType: ContentType.AUDIO_TRACK,
    sourceProvider: SourceProvider.AUDIUS,
    externalProviderId: 'aud-1',
    originalSourceUrl: 'https://audius.co/a/b',
    playbackMode: PlaybackMode.NATIVE_AUDIO,
    playbackReference: 'https://api.audius.co/v1/tracks/x/stream?app_name=arph0nx',
    rightsStatus: RightsStatus.LICENSED,
    creatorPermission: CreatorPermission.GRANTED,
    isMusicRelated: true,
    moderationStatus: ModerationStatus.APPROVED,
    aiConfidence: 0,
    submittedBy: 'admin',
    createdAt: null,
    updatedAt: null,
    discoveredAt: null,
    lastVerifiedAt: null,
    ...partial,
  } as Track;
}

function makeGenre(slug: string, parent = ''): Genre {
  return {
    id: slug,
    name: slug,
    slug,
    description: '',
    parentGenre: parent,
    categoryImage: '',
    isFeatured: false,
    isActive: true,
    sortOrder: 100,
    createdAt: null,
    updatedAt: null,
  } as Genre;
}

const NOW = Date.parse('2026-12-20T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

function main(): void {
  // ---------------------------------------------------------------------------
  // 1. Similarity scoring (transparent weighted formula)
  // ---------------------------------------------------------------------------
  const base = {
    artistName: 'Artist A',
    primaryGenre: 'phonk',
    genres: ['phonk', 'drift-phonk'],
    subgenres: ['drift-phonk'],
    tags: ['dark', 'bass'],
    language: 'English',
  };
  eq(similarityScore(base, { ...base }), 1, 'identical metadata → 1.0');

  const disjoint = {
    artistName: 'Someone Else',
    primaryGenre: 'classical',
    genres: ['classical'],
    subgenres: [],
    tags: ['piano'],
    language: 'Hindi',
  };
  eq(similarityScore(base, disjoint), 0, 'disjoint metadata → 0');

  eq(
    similarityScore(base, { ...base, artistName: 'Other', tags: [], subgenres: [], language: 'Hindi' }),
    0.5,
    'primary match alone → 0.5 (other factors dropped with their metadata)'
  );
  near(
    similarityScore(base, { ...base, primaryGenre: 'jazz', genres: ['jazz'] }),
    0.5,
    'different primary + no shared members → 0; shared subgenres/tags/artist/language carry 0.5'
  );

  eq(
    similarityScore({ artistName: 'X' }, { artistName: 'Y' }),
    0,
    'missing metadata handled without throwing'
  );
  eq(
    similarityScore({ artistName: 'Same' }, { artistName: 'same' }),
    0.15,
    'artist comparison is case-insensitive'
  );
  eq(
    similarityScore({ language: 'Unknown' }, { language: 'Unknown' }),
    0,
    'Unknown language never counts as a match'
  );
  near(
    similarityScore({ ...base, tags: ['dark'] }, { ...base, tags: ['dark', 'bass', 'drift'] }),
    0.95,
    'tag jaccard scales then caps at full weight inside total (capped at 1 overall)'
  );

  // ---------------------------------------------------------------------------
  // 2. Taste signals (preferences, favorites, history frequencies)
  // ---------------------------------------------------------------------------
  const favTrack = makeTrack({
    id: 'fav-1',
    artistName: 'Loved Artist',
    primaryGenre: 'lo-fi',
    genres: ['lo-fi'],
    tags: ['chill'],
    subgenres: ['hindi-lo-fi'],
    language: 'Hindi',
  });
  const input: TasteInput = {
    preferredGenres: ['phonk', 'lo-fi'],
    preferredLanguages: ['Hindi', 'English'],
    subgenres: ['hindi-lo-fi'],
    contentTypes: ['audio_track'],
    explicitFavoriteArtists: ['Pinned Artist'],
    favoriteTracks: [favTrack],
    favoriteRecords: [
      { trackId: 'fav-1', artistName: 'Loved Artist', primaryGenre: 'lo-fi' },
      { trackId: 'gone-1', artistName: 'Lost Artist', primaryGenre: 'rock' },
    ],
    history: [
      { trackId: 'h1', artistName: 'Loved Artist', primaryGenre: 'lo-fi' },
      { trackId: 'h2', artistName: 'Loved Artist', primaryGenre: 'lo-fi' },
      { trackId: 'h3', artistName: 'Fresh Artist', primaryGenre: 'phonk' },
    ],
  };
  const signals = buildTasteSignals(input);

  ok(signals.preferredGenres.has('phonk'), 'signals keep preferred genres');
  ok(signals.preferredLanguages.has('Hindi'), 'signals keep preferred languages');
  ok(signals.favoriteIds.has('fav-1') && signals.favoriteIds.has('gone-1'), 'all favourite ids');
  ok(signals.favoriteArtists.has('pinned artist'), 'explicit artist pins (normalised)');
  eq(
    signals.artistFreq.get('loved artist'),
    1 + 1 + 2 + 2,
    'artist freq = favorite(1) + resolved-favorite(1) + history(2×2)'
  );
  eq(signals.genreFreq.get('lo-fi'), 1 + 2 + 2 + 2, 'genre freq = record + favourite primary/genres + history×2');
  eq(signals.tagFreq.get('chill'), 1, 'tags collected from resolved favourites');
  eq(signals.subgenreFreq.get('hindi-lo-fi'), 2, 'subgenres collected from favourites AND preferred subgenres');
  eq(signals.recentTrackIds, ['h1', 'h2', 'h3'], 'recent ids most-recent-first, deduped');
  ok(signals.favoriteSeeds.length >= 1, 'similarity seeds present');
  ok(
    signals.favoriteSeeds.some((s) => s.artistName === 'Lost Artist'),
    'unresolved favourite still seeds similarity'
  );

  // History cap
  const manyHistory = Array.from({ length: 50 }, (_, i) => ({
    trackId: `t${i}`,
    primaryGenre: 'phonk',
  }));
  const capped = buildTasteSignals({ history: manyHistory });
  eq(
    capped.recentTrackIds.length,
    15,
    'recent suppression window capped (15)'
  );
  ok(capped.recentEntries.length <= 12, 'history signal entries capped');

  // Privacy by construction: signals from empty input are empty (guest).
  const guestSignals = buildTasteSignals({});
  eq(guestSignals.preferredGenres.size, 0, 'guest signals: no preferences');
  eq(guestSignals.recentTrackIds.length, 0, 'guest signals: no history');
  eq(guestSignals.favoriteSeeds.length, 0, 'guest signals: no favourites');

  // ---------------------------------------------------------------------------
  // 3. Preference-based ranking (exact weight arithmetic)
  // ---------------------------------------------------------------------------
  const rankSignals = buildTasteSignals({
    preferredGenres: ['phonk'],
    preferredLanguages: ['English'],
    contentTypes: ['audio_track'],
    explicitFavoriteArtists: ['Test Artist'],
    history: [{ trackId: 'other-1', primaryGenre: 'lo-fi', artistName: 'Someone' }],
  });

  const freshTrack = makeTrack({
    id: 'rank-1',
    primaryGenre: 'phonk',
    genres: ['phonk'],
    language: 'English',
    artistName: 'Test Artist',
    createdAt: daysAgo(2),
  });
  const ranked = scoreTrack(freshTrack, rankSignals, { now: NOW, phonkSlugs: ['phonk'] });
  const expected =
    RECO_WEIGHTS.preferredGenrePrimary +
    RECO_WEIGHTS.preferredLanguage +
    RECO_WEIGHTS.preferredContentType +
    RECO_WEIGHTS.favoriteArtist +
    RECO_WEIGHTS.freshness7d +
    RECO_WEIGHTS.phonkFlagship;
  eq(ranked.score, expected, 'score = exact sum of documented weights');
  ok(ranked.reasons.includes('preferred genre (primary)'), 'reason: primary genre');
  ok(ranked.reasons.includes('preferred language'), 'reason: language');
  ok(ranked.reasons.includes('favourite artist'), 'reason: pinned artist');
  ok(ranked.reasons.includes('fresh this week'), 'reason: freshness');

  // Member-only preferred genre
  const memberTrack = makeTrack({
    id: 'rank-2',
    primaryGenre: 'rock',
    genres: ['rock', 'phonk'],
    language: 'French',
    artistName: 'Nobody',
    createdAt: null,
  });
  const memberScore = scoreTrack(memberTrack, rankSignals, { now: NOW });
  eq(
    memberScore.score,
    RECO_WEIGHTS.preferredGenreMember + RECO_WEIGHTS.preferredContentType,
    'member genre match scores 18 (not 30), plus content-type bonus'
  );

  // Recently played suppression
  const recentSignals = buildTasteSignals({
    history: [{ trackId: 'rank-1', primaryGenre: 'phonk' }],
  });
  const suppressed = scoreTrack(freshTrack, recentSignals, { now: NOW });
  eq(
    suppressed.score,
    RECO_WEIGHTS.genreFrequencyMax +
      RECO_WEIGHTS.freshness7d +
      RECO_WEIGHTS.recentPlayPenalty,
    'recently played = genre bonus + freshness − 25 suppression'
  );
  ok(suppressed.reasons.includes('recently played (suppressed)'), 'suppression reason shown');

  // Freshness windows
  const thisMonth = scoreTrack(
    makeTrack({ id: 'f30', createdAt: daysAgo(20) }),
    buildTasteSignals({}),
    { now: NOW }
  );
  eq(thisMonth.score, RECO_WEIGHTS.freshness30d, '30-day freshness = 5');

  // rankTracks: order, dedupe, exclude, limit, suppression
  const catalog = [
    makeTrack({ id: 'a', title: 'A', primaryGenre: 'phonk', createdAt: daysAgo(1) }),
    makeTrack({ id: 'b', title: 'B', primaryGenre: 'rock', createdAt: daysAgo(40) }),
    makeTrack({ id: 'c', title: 'C', primaryGenre: 'phonk', createdAt: daysAgo(2) }),
    makeTrack({ id: 'a', title: 'A duplicate', primaryGenre: 'phonk' }),
    makeTrack({ id: 'd', title: 'D', primaryGenre: 'phonk' }),
  ];
  const phonkSlugs = ['phonk'];
  const rankedList = rankTracks(catalog, rankSignals, {
    limit: 10,
    now: NOW,
    phonkSlugs,
  });
  eq(rankedList.length, 4, 'duplicate ids collapsed');
  eq(rankedList[0].track.id, 'a', 'fresher preferred-genre track ranks first');
  eq(
    rankTracks(catalog, rankSignals, { limit: 2, now: NOW, phonkSlugs }).length,
    2,
    'limit honoured'
  );
  eq(
    rankTracks(catalog, rankSignals, { limit: 10, excludeIds: ['a'], now: NOW }).filter(
      (s) => s.track.id === 'a'
    ).length,
    0,
    'excludeIds honoured'
  );
  const suppressSignals = buildTasteSignals({ history: [{ trackId: 'a', primaryGenre: 'phonk' }] });
  eq(
    rankTracks(catalog, suppressSignals, { limit: 10, now: NOW }).filter(
      (s) => s.track.id === 'a'
    ).length,
    0,
    'recently played tracks are not re-recommended'
  );

  // ---------------------------------------------------------------------------
  // 4. Section building — full user
  // ---------------------------------------------------------------------------
  const fullCatalog = [
    makeTrack({ id: 'p1', title: 'Phonk One', primaryGenre: 'phonk', genres: ['phonk'], artistName: 'Drift King', language: 'English', createdAt: daysAgo(1), tags: ['dark'] }),
    makeTrack({ id: 'p2', title: 'Phonk Two', primaryGenre: 'drift-phonk', genres: ['phonk', 'drift-phonk'], artistName: 'New Artist', language: 'English', createdAt: daysAgo(3), tags: ['dark'] }),
    makeTrack({ id: 'l1', title: 'Lofi One', primaryGenre: 'lo-fi', genres: ['lo-fi'], subgenres: ['hindi-lo-fi'], artistName: 'Loved Artist', language: 'Hindi', createdAt: daysAgo(10), tags: ['chill'] }),
    makeTrack({ id: 'c1', title: 'Classical One', primaryGenre: 'classical', genres: ['classical'], artistName: 'Maestro', language: 'Instrumental', createdAt: daysAgo(50) }),
    makeTrack({ id: 'r1', title: 'Rock One', primaryGenre: 'rock', genres: ['rock'], artistName: 'Rockers', language: 'English', createdAt: daysAgo(5) }),
    makeTrack({ id: 'h1', title: 'Played Already', primaryGenre: 'phonk', genres: ['phonk'], artistName: 'Drift King', language: 'English', createdAt: daysAgo(4) }),
    makeTrack({ id: 'e1', title: 'Edit One', primaryGenre: 'phonk', genres: ['phonk'], artistName: 'Editor', language: 'English', contentType: ContentType.ANIME_EDIT, createdAt: daysAgo(2) }),
  ];
  const fullSignals = buildTasteSignals({
    preferredGenres: ['phonk', 'lo-fi'],
    preferredLanguages: ['English', 'Hindi'],
    explicitFavoriteArtists: ['Drift King'],
    favoriteTracks: [fullCatalog[2], fullCatalog[0]], // lofi one + phonk one
    favoriteRecords: [{ trackId: 'l1', artistName: 'Loved Artist', primaryGenre: 'lo-fi' }],
    history: [
      { trackId: 'h1', artistName: 'Drift King', primaryGenre: 'phonk', progressSec: 40, completed: false },
      { trackId: 'missing', artistName: 'Ghost', primaryGenre: 'rock' },
    ],
  });
  const genres = [makeGenre('phonk'), makeGenre('drift-phonk', 'phonk'), makeGenre('lo-fi')];

  const sections = buildPersonalizedSections({
    catalog: fullCatalog,
    signals: fullSignals,
    genres,
    phonkSlugs,
    limit: 6,
    now: NOW,
    seed: '2026-12-20',
  });

  const keys = sections.map((s) => s.key);
  eq(keys[0], 'madeForYou', 'spec order: Made for You first');
  eq(keys[keys.length - 1], 'phonkPicks', 'spec order: Phonk Picks last');
  ok(keys.includes('becauseYouListen'), 'Because You Listen present');
  ok(keys.includes('favouriteGenres'), 'Favourite Genres present');
  ok(keys.includes('similarMusic'), 'Similar Music present');
  ok(keys.includes('discoverArtists'), 'Discover Artists present');
  ok(keys.includes('continueListening'), 'Continue Listening present');
  ok(keys.includes('freshDiscoveries'), 'Fresh Discoveries present');
  ok(keys.includes('exploreGenres'), 'Explore Outside Taste present');

  const madeForYou = sections.find((s) => s.key === 'madeForYou')!;
  ok(
    madeForYou.tracks.every((t) => t.id !== 'h1'),
    'Made for You suppresses recently played'
  );

  const continueSec = sections.find((s) => s.key === 'continueListening')!;
  eq(continueSec.tracks.map((t) => t.id), ['h1'], 'Continue Listening resolves history (missing skipped)');
  eq(continueSec.resumeById?.get('h1'), 40, 'resume point from recorded progress');

  const similar = sections.find((s) => s.key === 'similarMusic')!;
  ok(similar.tracks.every((t) => t.id !== 'l1'), 'Similar Music excludes the seed itself');
  ok(
    similar.tracks.some((t) => t.id === 'p2' || t.id === 'p1'),
    'Similar Music surfaces genre/tag neighbours'
  );

  const artistsSec = sections.find((s) => s.key === 'discoverArtists')!;
  ok(
    artistsSec.tracks.every((t) => t.artistName !== 'Drift King'),
    'Discover Artists skips heavily-heard artists'
  );
  eq(
    new Set(artistsSec.tracks.map((t) => t.artistName)).size,
    artistsSec.tracks.length,
    'one track per artist in Discover Artists'
  );

  const explore = sections.find((s) => s.key === 'exploreGenres')!;
  ok(
    explore.tracks.every(
      (t) => !['phonk', 'drift-phonk', 'lo-fi'].includes(t.primaryGenre)
    ),
    'Explore Outside Taste has zero taste-genre overlap'
  );

  const phonkSec = sections.find((s) => s.key === 'phonkPicks')!;
  ok(
    phonkSec.tracks.every((t) =>
      [t.primaryGenre, ...t.genres].some((g) => phonkSlugs.includes(g))
    ),
    'Phonk Picks contains only phonk-family tracks'
  );
  ok(phonkSec.tracks.every((t) => t.id !== 'h1'), 'Phonk Picks also suppresses recent plays');

  // Per-section uniqueness + recent suppression (cross-section dedupe is
  // best-effort with an overlap fallback on small catalogues — documented).
  const recoKeys = ['madeForYou', 'becauseYouListen', 'favouriteGenres', 'similarMusic', 'discoverArtists', 'exploreGenres'];
  for (const sec of sections.filter((s) => recoKeys.includes(s.key))) {
    eq(
      new Set(sec.tracks.map((t) => t.id)).size,
      sec.tracks.length,
      `${sec.key} has no internal duplicates`
    );
    ok(
      sec.tracks.every((t) => t.id !== 'h1'),
      `${sec.key} suppresses the recently played track`
    );
  }

  // Deterministic explore rotation
  const exploreA = buildPersonalizedSections({
    catalog: fullCatalog, signals: fullSignals, genres, phonkSlugs, now: NOW, seed: 'seed-a',
  }).find((s) => s.key === 'exploreGenres');
  const exploreB = buildPersonalizedSections({
    catalog: fullCatalog, signals: fullSignals, genres, phonkSlugs, now: NOW, seed: 'seed-b',
  }).find((s) => s.key === 'exploreGenres');
  const rotateX = deterministicRotate([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'x');
  const rotateX2 = deterministicRotate([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'x');
  eq(rotateX, rotateX2, 'deterministicRotate is stable for the same seed');
  ok(exploreA && exploreB, 'explore section exists for both seeds');
  ok(hashString('abc') === hashString('abc'), 'hashString stable');

  // ---------------------------------------------------------------------------
  // 5. New-user / guest fallback
  // ---------------------------------------------------------------------------
  const newUserSections = buildPersonalizedSections({
    catalog: fullCatalog,
    signals: buildTasteSignals({ preferredGenres: ['phonk'] }),
    genres,
    phonkSlugs,
    limit: 6,
    now: NOW,
    seed: '2026-12-20',
  });
  const newKeys = newUserSections.map((s) => s.key);
  ok(newKeys.includes('madeForYou'), 'new user still gets Made for You (honest fallback)');
  ok(!newKeys.includes('becauseYouListen'), 'no Because You Listen without listening data');
  ok(!newKeys.includes('continueListening'), 'no Continue Listening without history');
  ok(!newKeys.includes('similarMusic'), 'no Similar Music without favourites');
  ok(newKeys.includes('exploreGenres'), 'Explore row appears when a taste profile exists (phonk)');
  ok(newKeys.includes('discoverArtists'), 'with no heavy artists, everyone is a new artist');
  ok(newKeys.includes('phonkPicks'), 'Phonk Picks always present (flagship)');

  const guestSections = buildPersonalizedSections({
    catalog: fullCatalog,
    signals: buildTasteSignals({}),
    genres,
    phonkSlugs,
    limit: 6,
    now: NOW,
  });
  ok(guestSections.length >= 2, 'guest-equivalent input never crashes');
  eq(
    guestSections.find((s) => s.key === 'madeForYou')!.tracks.length > 0,
    true,
    'fallback Made for You shows catalogue content for empty signals'
  );

  const emptyCatalogSections = buildPersonalizedSections({
    catalog: [],
    signals: buildTasteSignals({}),
    genres,
    phonkSlugs,
    now: NOW,
  });
  eq(
    emptyCatalogSections.find((s) => s.key === 'madeForYou')!.tracks.length,
    0,
    'empty catalogue → honest empty Made for You'
  );
  eq(
    emptyCatalogSections.find((s) => s.key === 'phonkPicks')!.tracks.length,
    0,
    'empty catalogue → honest empty Phonk Picks'
  );

  // ---------------------------------------------------------------------------
  // 6. Resume gating
  // ---------------------------------------------------------------------------
  eq(resumePointFor({ progressSec: 40, completed: false }), 40, 'resume at recorded progress');
  eq(resumePointFor({ progressSec: 2, completed: false }), null, 'no resume below 5s');
  eq(resumePointFor({ progressSec: 90, completed: true }), null, 'completed tracks start fresh');
  eq(resumePointFor({}), null, 'missing progress → no resume');

  // ---------------------------------------------------------------------------
  // 7. Device preference store
  // ---------------------------------------------------------------------------
  store.clear();
  eq(loadRecoPrefs(), DEFAULT_RECO_PREFS, 'empty storage → defaults');

  const junk = sanitizeRecoPrefs({
    subgenres: [' Drift ', 'drift', '', 42, 'x'.repeat(200)],
    contentTypes: ['audio_track', 'nonsense', 'music_edit', 7],
    favoriteArtists: ['A', 'a', ' B ', null],
    onboarded: 'yes',
  });
  eq(
    junk.subgenres,
    ['Drift', 'x'.repeat(64)],
    'subgenres trimmed, deduped, non-strings dropped, overlong strings truncated'
  );
  eq(junk.contentTypes, ['audio_track', 'music_edit'], 'content types validated against enum');
  eq(junk.favoriteArtists, ['A', 'B'], 'artists deduped case-insensitively');
  eq(junk.onboarded, false, 'onboarded only true for literal true');

  const many = sanitizeRecoPrefs({
    subgenres: Array.from({ length: 50 }, (_, i) => `sg-${i}`),
    favoriteArtists: Array.from({ length: 80 }, (_, i) => `artist-${i}`),
  });
  eq(many.subgenres.length, RECO_PREFS_LIMITS.subgenres, 'subgenre cap enforced');
  eq(many.favoriteArtists.length, RECO_PREFS_LIMITS.favoriteArtists, 'artist cap enforced');

  const saved = saveRecoPrefs({ subgenres: ['lo-fi'], onboarded: true });
  eq(saved.subgenres, ['lo-fi'], 'save returns merged prefs');
  eq(loadRecoPrefs().onboarded, true, 'prefs persist to localStorage');
  eq(loadRecoPrefs().subgenres, ['lo-fi'], 'persisted subgenres reload');

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log('');
  if (failures.length === 0) {
    console.log(`RECOMMENDATION TESTS OK — ${passed} passed`);
  } else {
    console.log(
      `RECOMMENDATION TESTS FAILED — ${passed} passed, ${failures.length} failed:`
    );
    for (const f of failures) console.log(`  · ${f}`);
    process.exitCode = 1;
  }
}

void main();
