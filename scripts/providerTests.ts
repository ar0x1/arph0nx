/**
 * Milestone 2 provider test suite — deterministic, offline, zero-quota.
 *
 *   npm run test:providers        (tsx scripts/providerTests.ts)
 *
 * Covers (per acceptance criteria):
 *   1. Search + normalization for Audius and YouTube (mocked fetch)
 *   2. Duplicate detection (dedupe + import duplicate guard contract)
 *   3. Genre mapping (provider genres/queries → Firestore slugs)
 *   4. Non-music filtering (deterministic rules, honest uncertain state)
 *   5. Provider failure handling (network / 429 / 5xx / not configured)
 *   6. Quota-limit handling (YouTube daily cap enforced BEFORE fetching)
 *   7. Firestore pending submission shape (rules allowlist + pending status)
 *   8. Admin approval permission gate (isBootstrappedAdmin)
 *   9. Playback source selection / native rights eligibility
 *
 * No network access: every fetch is mocked; localStorage is shimmed.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Environment shims — executed before tests; provider modules only read
// import.meta.env and register functions at import time (no top-level I/O).
// ---------------------------------------------------------------------------

const store = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).window = globalThis;
try {
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageShim,
    configurable: true,
  });
} catch {
  (globalThis as any).localStorage = localStorageShim;
}

type FetchHandler = (url: string) => Promise<Response> | Response;
let fetchHandler: FetchHandler | null = null;
const fetchCalls: string[] = [];

(globalThis as any).fetch = async (input: any) => {
  const url =
    typeof input === 'string' ? input : String(input?.url ?? input?.toString?.() ?? input);
  fetchCalls.push(url);
  if (!fetchHandler) throw new Error(`Unmocked fetch attempted: ${url}`);
  return fetchHandler(url);
};

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ---------------------------------------------------------------------------
// Imports (ESM hoisting: shims above run after module graph loads — verified
// safe because no provider module performs top-level I/O).
// ---------------------------------------------------------------------------

import {
  mapAudiusGenre,
  mapQueryToGenre,
  slugToQuery,
  inferLanguage,
  inferContentType,
  splitProviderTags,
  DISCOVERY_PRESETS,
} from '../src/providers/genreMapping';
import { judgeContent, isDiscoverable } from '../src/providers/contentRules';
import { AudiusProvider } from '../src/providers/audius/AudiusProvider';
import { YouTubeProvider } from '../src/providers/youtube/YouTubeProvider';
import {
  ProviderError,
  getYouTubeApiKey,
  isDiscoveryTrackId,
  isEligibleForNativePlayback,
  discoveryTrackId,
} from '../src/providers/providerInterfaces';
import { candidateToTrack, dedupeCandidates } from '../src/providers/discovery';
import {
  getYtQuota,
  reserveYtUnits,
  resetYtQuota,
  YT_DAILY_CAP,
  recordProviderSuccess,
  getProviderHealth,
} from '../src/providers/providerStatus';
import { buildPendingImportDoc } from '../src/services/trackService';
import { isBootstrappedAdmin } from '../src/services/authService';
import { ContentType, CreatorPermission, PlaybackMode, RightsStatus, SourceProvider } from '../src/types/models';

// ---------------------------------------------------------------------------
// Tiny assertion harness
// ---------------------------------------------------------------------------

let passed = 0;
const failures: string[] = [];

function ok(cond: unknown, label: string): void {
  if (cond) {
    passed += 1;
  } else {
    failures.push(label);
    console.error(`  ✗ ${label}`);
  }
}

function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
  } else {
    failures.push(`${label} (expected ${e}, got ${a})`);
    console.error(`  ✗ ${label} — expected ${e}, got ${a}`);
  }
}

async function expectProviderError(
  fn: () => Promise<unknown>,
  kind: string,
  label: string
): Promise<void> {
  try {
    await fn();
    failures.push(`${label} (no error thrown)`);
    console.error(`  ✗ ${label} — expected ProviderError(${kind}), none thrown`);
  } catch (err) {
    if (err instanceof ProviderError && err.kind === kind) {
      passed += 1;
    } else {
      failures.push(`${label} (got ${err instanceof Error ? err.message : String(err)})`);
      console.error(
        `  ✗ ${label} — expected ProviderError(${kind}), got ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const AUDIUS_TRACK_STREAMABLE = {
  id: 'NlV7dpp',
  title: 'Midnight Drift',
  description: 'phonk banger',
  genre: 'Hip-Hop/Rap',
  tags: 'phonk,drift phonk,music',
  duration: 142,
  permalink: '/someuser/midnight-drift',
  release_date: '2026-01-05',
  play_count: 1234,
  is_streamable: true,
  is_available: true,
  artwork: { '150x150': 'https://audius.co/pic150.jpg', '480x480': 'https://audius.co/pic480.jpg' },
  access: { stream: true },
  user: { id: 'u1', name: 'Some Artist', handle: 'someuser', is_verified: true, follower_count: 10 },
};

const AUDIUS_TRACK_NOT_STREAMABLE = {
  ...AUDIUS_TRACK_STREAMABLE,
  id: 'blocked1',
  title: 'Blocked Track',
  is_streamable: false,
  access: { stream: false },
  artwork: null,
  user: { id: 'u2', name: 'Other', handle: 'other' },
};

const YT_SEARCH_ITEM = {
  id: { videoId: 'dQw4w9WgXcQ' },
  snippet: {
    publishedAt: '2026-12-01T10:00:00Z',
    channelId: 'UC123',
    title: 'Official Audio — Neon Streets',
    description: 'the official audio of the song',
    channelTitle: 'Neon Records',
    liveBroadcastContent: 'none',
    thumbnails: { high: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg' } },
  },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log('── Genre mapping ──');
  eq(mapAudiusGenre('Hip-Hop/Rap'), 'hip-hop', 'Audius Hip-Hop/Rap → hip-hop');
  eq(mapAudiusGenre('Electronic'), 'electronic', 'Audius Electronic → electronic');
  eq(mapAudiusGenre('Lo-Fi'), 'lo-fi', 'Audius Lo-Fi → lo-fi');
  eq(mapAudiusGenre(''), 'other', 'Empty Audius genre → other');
  eq(mapAudiusGenre('Some Obscure Genre'), 'other', 'Unknown Audius genre → other (never rejects)');
  eq(mapQueryToGenre('brazilian phonk music'), 'brazilian-phonk', 'query brazilian phonk');
  eq(mapQueryToGenre('hindi lofi songs'), 'hindi-lo-fi', 'query hindi lofi');
  eq(mapQueryToGenre('drift phonk mix'), 'drift-phonk', 'query drift phonk');
  eq(mapQueryToGenre('lofi beats'), 'lo-fi', 'query lofi');
  eq(mapQueryToGenre('hip hop mixtape'), 'hip-hop', 'query hip hop');
  eq(mapQueryToGenre('completely unrelated text'), '', 'unrelated query → no forced genre');
  eq(slugToQuery('drift-phonk'), 'drift phonk music', 'slugToQuery');
  eq(inferLanguage('hindi songs'), 'Hindi', 'language hindi');
  eq(inferLanguage('brazilian phonk'), 'Portuguese', 'language portuguese');
  eq(inferLanguage('whatever'), 'Unknown', 'language fallback unknown');
  eq(inferContentType('anime music edit phonk'), ContentType.ANIME_EDIT, 'content type anime edit');
  eq(inferContentType('phonk song'), ContentType.AUDIO_TRACK, 'content type audio track');
  eq(splitProviderTags('phonk, Drift ,phonk,  '), ['phonk', 'drift'], 'tag split + dedupe + case');
  eq(
    Object.keys(DISCOVERY_PRESETS).length,
    12,
    'all 12 discovery presets present (phonk, drift, brazil, hindi/english songs+lofi, hiphop, electronic, instrumental, anime, automotive)'
  );

  console.log('── Deterministic content rules ──');
  eq(judgeContent({ title: 'Best Gameplay Moments Ever' }).verdict, 'reject', 'gaming rejected');
  eq(judgeContent({ title: 'Full Podcast Episode #42' }).verdict, 'reject', 'podcast rejected');
  eq(judgeContent({ title: 'Minecraft phonk mix' }).verdict, 'reject', 'gaming beats music keyword');
  eq(judgeContent({ title: 'Joe Rogan full interview with a programmer' }).verdict, 'reject', 'full interview rejected');
  eq(judgeContent({ title: 'Daily Vlog: my morning routine' }).verdict, 'reject', 'vlog rejected');
  eq(
    judgeContent({ title: 'Official Audio — Neon Streets', channel: 'Neon Records' }).verdict,
    'pass',
    'official audio passes'
  );
  eq(
    judgeContent({ title: 'Some Vague Upload' }).verdict,
    'uncertain',
    'uncertain stays honest (not fabricated as verified)'
  );
  eq(
    judgeContent({ title: 'whatever', youtubeCategoryId: '10' }).verdict,
    'pass',
    'youtube music category passes'
  );
  eq(
    judgeContent({ title: 'अजनबी लोफ़ी गाना Hindi Lo-Fi', providerGenre: '' }).verdict,
    'pass',
    'non-English lofi title passes (multi-language never rejected)'
  );
  eq(
    judgeContent({ title: 'Lofi hindi song', providerGenre: 'Lo-Fi' }).verdict,
    'pass',
    'provider genre passes'
  );
  ok(isDiscoverable(judgeContent({ title: 'Some Vague Upload' })), 'uncertain still discoverable');
  ok(!isDiscoverable(judgeContent({ title: 'gameplay walkthrough' })), 'reject not discoverable');

  console.log('── Audius normalization (mocked fetch) ──');
  const audius = new AudiusProvider();
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE, AUDIUS_TRACK_NOT_STREAMABLE] });
    if (url.includes('/v1/users/search'))
      return jsonRes({
        data: [{ id: 'u1', name: 'Some Artist', handle: 'someuser', is_verified: true, profile_picture: { '150x150': 'https://audius.co/pp.jpg' } }],
      });
    return jsonRes({ error: 'unexpected endpoint' }, 404);
  };

  const audiusSearch = await audius.search({ query: 'phonk', limit: 5 });
  eq(audiusSearch.items.length, 2, 'audius search returns both candidates');
  const a1 = audiusSearch.items[0];
  eq(a1.sourceProvider, SourceProvider.AUDIUS, 'audius sourceProvider preserved');
  eq(a1.externalProviderId, 'NlV7dpp', 'audius external id preserved');
  eq(a1.originalSourceUrl, 'https://audius.co/someuser/midnight-drift', 'audius permalink → share URL');
  eq(a1.artworkUrl, 'https://audius.co/pic480.jpg', 'artwork picks 480x480');
  eq(a1.playbackMode, PlaybackMode.NATIVE_AUDIO, 'streamable → native_audio');
  ok(a1.playbackReference.includes('/v1/tracks/NlV7dpp/stream'), 'stream uses official endpoint');
  eq(a1.rightsStatus, RightsStatus.LICENSED, 'audius streamable → licensed');
  eq(a1.creatorPermission, CreatorPermission.NOT_REQUIRED, 'audius streamable → not_required');
  eq(a1.attribution, 'Some Artist (@someuser) on Audius', 'attribution preserved');
  ok(a1.suggestedGenres.includes('phonk') || a1.suggestedGenres.includes('drift-phonk'), 'phonk tag refines genres');
  eq(a1.publishedAt, '2026-01-05', 'release date mapped');
  eq(a1.contentVerdict, 'pass', 'audius item passes content rules');
  const a2 = audiusSearch.items[1];
  eq(a2.playbackMode, PlaybackMode.EXTERNAL_LINK, 'non-streamable → external_link');
  eq(a2.rightsStatus, RightsStatus.UNVERIFIED, 'non-streamable → unverified');
  eq(a2.artworkUrl, '', 'missing artwork → empty (halftone fallback)');

  const artists = await audius.searchArtists('some artist');
  eq(artists.length, 1, 'audius artist search maps');
  eq(artists[0].externalProviderId, 'u1', 'artist id mapped');
  eq(artists[0].url, 'https://audius.co/someuser', 'artist URL from handle');

  // Failure modes
  fetchHandler = () => jsonRes({ error: 'slow down' }, 429);
  await expectProviderError(() => audius.search({ query: 'x' }), 'rate_limit', 'audius 429 → rate_limit');
  fetchHandler = () => jsonRes({ error: 'boom' }, 500);
  await expectProviderError(() => audius.search({ query: 'x' }), 'provider', 'audius 500 → provider error');
  fetchHandler = () => {
    throw new TypeError('network down');
  };
  await expectProviderError(() => audius.search({ query: 'x' }), 'network', 'audius network failure → network');

  const audiusHealth = getProviderHealth().audius;
  ok(audiusHealth && audiusHealth.requestCount > 0, 'audius health records successes');
  ok(audiusHealth && audiusHealth.lastError, 'audius health records last error');

  console.log('── YouTube normalization + quota (mocked fetch) ──');
  const youtube = new YouTubeProvider();
  eq(getYouTubeApiKey(), '', 'no youtube key by default (disconnected state)');

  // Not configured → clear setup error, NO fetch fired.
  fetchCalls.length = 0;
  fetchHandler = () => jsonRes({ items: [] });
  await expectProviderError(() => youtube.search({ query: 'phonk' }), 'not_configured', 'youtube without key → not_configured');
  eq(fetchCalls.length, 0, 'no YouTube request fired without a key');

  // Configure a key for the remaining tests (Node env fallback path).
  process.env.VITE_YOUTUBE_DATA_API_KEY = 'TEST_KEY_NOT_A_REAL_SECRET';
  eq(getYouTubeApiKey(), 'TEST_KEY_NOT_A_REAL_SECRET', 'key read after env set');

  resetYtQuota();
  fetchCalls.length = 0;
  fetchHandler = (url) => {
    if (url.includes('/youtube/v3/search')) return jsonRes({ items: [YT_SEARCH_ITEM], nextPageToken: 'NEXT' });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const ytResult = await youtube.search({ query: 'phonk music', limit: 5, order: 'date' });
  eq(ytResult.items.length, 1, 'youtube search returns mapped item');
  const y1 = ytResult.items[0];
  eq(y1.sourceProvider, SourceProvider.YOUTUBE, 'youtube sourceProvider');
  eq(y1.externalProviderId, 'dQw4w9WgXcQ', 'youtube videoId');
  eq(y1.originalSourceUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube watch URL');
  eq(y1.playbackMode, PlaybackMode.EMBED_VIDEO, 'youtube → embed_video');
  eq(y1.rightsStatus, RightsStatus.EMBED_ONLY, 'youtube → embed_only rights');
  eq(y1.artworkUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg', 'thumbnail mapped');
  eq(y1.artistName, 'Neon Records', 'channel title → artist');
  eq(y1.publishedAt, '2026-12-01T10:00:00Z', 'publishedAt mapped');
  eq(ytResult.nextCursor, 'NEXT', 'next page token surfaced as cursor');
  ok(
    fetchCalls[0].includes('videoCategoryId=10') && fetchCalls[0].includes('type=video'),
    'music-only search params (type=video, category 10)'
  );
  ok(fetchCalls[0].includes('order=date'), 'latest-first ordering honoured');
  ok(fetchCalls[0].includes('safeSearch=strict'), 'safeSearch strict');
  eq(getYtQuota().used, 100, 'search reserved exactly 100 units');

  // Quota cap: exhaust the daily allowance, next search must fail BEFORE fetch.
  store.set(
    'arph0nx.ytQuota',
    JSON.stringify({ date: new Date().toISOString().slice(0, 10), used: YT_DAILY_CAP, cap: YT_DAILY_CAP })
  );
  fetchCalls.length = 0;
  await expectProviderError(() => youtube.search({ query: 'x' }), 'quota', 'youtube cap exhausted → quota error');
  eq(fetchCalls.length, 0, 'no fetch fired once quota is exhausted');
  const reserve = reserveYtUnits(100);
  eq(reserve.ok, false, 'reserveYtUnits refuses beyond cap');
  resetYtQuota();
  eq(reserveYtUnits(100).ok, true, 'reserveYtUnits allows within cap');

  // API error mapping: quota reason → quota kind.
  store.set(
    'arph0nx.ytQuota',
    JSON.stringify({ date: new Date().toISOString().slice(0, 10), used: 0, cap: YT_DAILY_CAP })
  );
  fetchHandler = () =>
    jsonRes(
      { error: { code: 403, message: 'Daily Limit Exceeded', errors: [{ reason: 'dailyLimitExceeded' }] } },
      403
    );
  await expectProviderError(() => youtube.search({ query: 'x' }), 'quota', 'google quota reason → quota kind');

  // Invalid key → auth kind with setup instructions.
  store.set(
    'arph0nx.ytQuota',
    JSON.stringify({ date: new Date().toISOString().slice(0, 10), used: 0, cap: YT_DAILY_CAP })
  );
  fetchHandler = () =>
    jsonRes({ error: { code: 400, message: 'API key not valid', errors: [{ reason: 'keyInvalid' }] } }, 400);
  await expectProviderError(() => youtube.search({ query: 'x' }), 'auth', 'invalid key → auth kind');

  // YouTube non-music rejection even inside category filter.
  fetchHandler = () =>
    jsonRes({
      items: [
        { id: { videoId: 'gaming1' }, snippet: { ...YT_SEARCH_ITEM.snippet, title: 'Minecraft gameplay highlights', channelTitle: 'GamersTV' } },
      ],
    });
  const ytFiltered = await youtube.search({ query: 'music' });
  eq(ytFiltered.items.length, 0, 'gaming title rejected by content rules');

  console.log('── Duplicate detection ──');
  const dupes = dedupeCandidates([a1, a1, a2, { ...a1 }]);
  eq(dupes.length, 2, 'dedupe keeps first occurrence per provider id');
  eq(
    dedupeCandidates([a1, { ...a1, externalProviderId: 'other' }]).length,
    2,
    'different external ids are not collapsed'
  );
  // Import-level duplicate guard: findDuplicateTrack runs against Firestore
  // (covered by the index (sourceProvider, externalProviderId) declared in
  // firestore.indexes.json); here we verify the ids the guard keys on.
  eq(
    [a1.sourceProvider, a1.externalProviderId].join(':'),
    'audius:NlV7dpp',
    'duplicate guard key shape stable'
  );

  console.log('── Local discovery records ──');
  const localTrack = candidateToTrack(a1);
  eq(localTrack.moderationStatus, 'pending', 'discovery record is pending (never auto-approved)');
  eq(localTrack.id, 'aud-NlV7dpp', 'discovery id prefix aud-');
  eq(isDiscoveryTrackId(localTrack.id), true, 'discovery id detected');
  ok(!isDiscoveryTrackId('imp-123-abc'), 'imported catalogue id is not a discovery id');
  eq(discoveryTrackId(SourceProvider.YOUTUBE, 'dQw4w9WgXcQ'), 'yt-dQw4w9WgXcQ', 'yt discovery id');
  eq(localTrack.submittedBy, 'provider-discovery', 'local-only marker');
  ok(/^[a-zA-Z0-9_-]+$/.test(localTrack.id), 'discovery id matches ID_REGEX');
  ok(/^[a-z0-9-]+$/.test(localTrack.primaryGenre), 'primaryGenre matches SLUG_REGEX');

  console.log('── Firestore pending submission shape (rules allowlist) ──');
  const REQUIRED_KEYS = [
    'id', 'title', 'artistId', 'artistName', 'albumId', 'artworkUrl',
    'genres', 'primaryGenre', 'subgenres', 'language', 'tags',
    'contentType', 'sourceProvider', 'externalProviderId',
    'originalSourceUrl', 'playbackMode', 'playbackReference',
    'rightsStatus', 'creatorPermission', 'isMusicRelated',
    'moderationStatus', 'aiConfidence', 'submittedBy',
    'createdAt', 'updatedAt', 'discoveredAt', 'lastVerifiedAt',
  ];
  const ALLOWED_EXTRA = ['durationSec', 'attribution'];
  const pending = buildPendingImportDoc('admin-uid-1', a1, { primaryGenre: 'phonk' });
  const keys = Object.keys(pending);
  const missing = REQUIRED_KEYS.filter((k) => !keys.includes(k));
  const invalid = keys.filter((k) => !REQUIRED_KEYS.includes(k) && !ALLOWED_EXTRA.includes(k));
  eq(missing, [], 'pending doc has every required blueprint key');
  eq(invalid, [], 'pending doc adds no keys outside the rules allowlist');
  eq(pending.moderationStatus, 'pending', 'import lands as pending — never auto-approved');
  eq(pending.submittedBy, 'admin-uid-1', 'import attributed to the admin');
  ok(/^imp-\d+-[a-z0-9]+$/.test(pending.id), 'import id format imp-<ts>-<rand>');
  ok(/^[a-zA-Z0-9_-]+$/.test(pending.id), 'import id matches ID_REGEX');
  ok(!('durationSec' in pending) || typeof pending.durationSec === 'number', 'durationSec absent-or-number');
  ok('createdAt' in pending && 'updatedAt' in pending && 'discoveredAt' in pending && 'lastVerifiedAt' in pending, 'all four timestamps present (serverTimestamp on write)');
  eq(pending.genres[0], 'phonk', 'primaryGenre override applied');

  const ytPending = buildPendingImportDoc('admin-uid-1', y1);
  eq(ytPending.playbackMode, PlaybackMode.EMBED_VIDEO, 'youtube import keeps embed playback');
  eq(ytPending.rightsStatus, RightsStatus.EMBED_ONLY, 'youtube import keeps embed_only rights');

  console.log('── Admin approval permission gate ──');
  const adminUser = {
    uid: 'admin1',
    email: 'killtoneizuku@gmail.com',
    emailVerified: true,
    isAnonymous: false,
    displayName: 'Admin',
    photoURL: null,
    providerId: 'password',
    phoneNumber: null,
    deleteAccount: async () => undefined,
    reload: async () => undefined,
    getIdToken: async () => 'x',
  } as any;
  ok(isBootstrappedAdmin(adminUser), 'bootstrapped admin accepted');
  ok(!isBootstrappedAdmin({ ...adminUser, email: 'someone@example.com' }), 'non-admin email rejected');
  ok(!isBootstrappedAdmin({ ...adminUser, emailVerified: false }), 'unverified admin rejected');
  ok(!isBootstrappedAdmin(null), 'anonymous rejected');
  ok(
    isBootstrappedAdmin({ ...adminUser, email: 'KillToneIzuku@Gmail.com' }),
    'admin email case-insensitive'
  );

  console.log('── Playback source selection / rights gate ──');
  ok(
    isEligibleForNativePlayback({
      playbackMode: PlaybackMode.NATIVE_AUDIO,
      rightsStatus: RightsStatus.LICENSED,
      creatorPermission: CreatorPermission.NOT_REQUIRED,
    }),
    'audius-style licensed + not_required → native eligible'
  );
  ok(
    !isEligibleForNativePlayback({
      playbackMode: PlaybackMode.NATIVE_AUDIO,
      rightsStatus: RightsStatus.UNVERIFIED,
      creatorPermission: CreatorPermission.UNKNOWN,
    }),
    'unverified native → NOT eligible (honest unsupported)'
  );
  ok(
    !isEligibleForNativePlayback({
      playbackMode: PlaybackMode.EMBED_VIDEO,
      rightsStatus: RightsStatus.EMBED_ONLY,
      creatorPermission: CreatorPermission.UNKNOWN,
    }),
    'embed mode is not native-eligible (embed path used instead)'
  );
  eq(candidateToTrack(a1).playbackMode, PlaybackMode.NATIVE_AUDIO, 'audius candidate selects native source');
  eq(candidateToTrack(y1).playbackMode, PlaybackMode.EMBED_VIDEO, 'youtube candidate selects embed source');
  ok(isDiscoveryTrackId(candidateToTrack(a1).id), 'discovery ids are isolated from catalogue ids');

  console.log('── Provider health recording ──');
  recordProviderSuccess('youtube');
  const ytHealth = getProviderHealth().youtube;
  ok(ytHealth && ytHealth.lastSuccessAt !== null, 'youtube success recorded for dashboard');

  // ---------------------------------------------------------------------------
  console.log('');
  if (failures.length === 0) {
    console.log(`PROVIDER TESTS OK — ${passed} passed`);
  } else {
    console.log(`PROVIDER TESTS FAILED — ${passed} passed, ${failures.length} failed:`);
    for (const f of failures) console.log(`  · ${f}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('PROVIDER TESTS CRASHED:', err);
  process.exitCode = 1;
});
