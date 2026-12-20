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
  SUPPORTED_LANGUAGES,
  languageMatches,
  CORE_GENRE_SUGGESTIONS,
} from '../src/providers/genreMapping';
import {
  DEFAULT_CONTENT_RULE_CONFIG,
  judgeContent as judgeWithConfig,
  loadContentRuleConfig,
  saveContentRuleConfig,
  resetContentRuleConfig,
  validateRuleConfig,
  type ContentRuleConfig,
} from '../src/providers/contentRules';
import {
  normalizeIdentity,
  identitiesMatch,
  findIdentityMatches,
  scanCatalogueDuplicates,
  flagDiscoveryDuplicates,
  sourceReferenceFor,
} from '../src/services/duplicateDetection';
import {
  runDiscovery,
  clearDiscoveryCache,
  getDiscoverySettings,
  saveDiscoverySettings,
} from '../src/services/musicDiscoveryService';
import { appendDiscoveryLog, listDiscoveryLog, clearDiscoveryLog } from '../src/services/discoveryLog';
import { buildMetadataPatch, verifyPlaybackReference } from '../src/services/trackService';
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
import {
  ContentType,
  CreatorPermission,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type Track,
} from '../src/types/models';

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

  // =========================================================================
  // Milestone 3 — discovery engine, filtering, duplicates, catalogue tools
  // =========================================================================

  console.log('── Configurable content rules ──');
  resetContentRuleConfig();
  eq(loadContentRuleConfig().denyPatterns.length, DEFAULT_CONTENT_RULE_CONFIG.denyPatterns.length, 'default rules load when none saved');
  const customCfg: ContentRuleConfig = {
    denyPatterns: [...DEFAULT_CONTENT_RULE_CONFIG.denyPatterns, { pattern: 'unlisted reaction', label: 'reaction video' }],
    allowPatterns: [{ pattern: 'night drive', label: 'night-drive marker' }],
  };
  const cfgErrors = validateRuleConfig(customCfg);
  eq(cfgErrors, [], 'valid custom config passes validation');
  ok(validateRuleConfig({ denyPatterns: [{ pattern: '[invalid(', label: 'bad' }], allowPatterns: [] }).length > 0, 'invalid regex rejected');
  saveContentRuleConfig(customCfg);
  eq(loadContentRuleConfig().denyPatterns.length, DEFAULT_CONTENT_RULE_CONFIG.denyPatterns.length + 1, 'custom config persists');
  eq(judgeWithConfig({ title: 'My unlisted reaction video' }, loadContentRuleConfig()).verdict, 'reject', 'custom deny rule applies');
  eq(judgeWithConfig({ title: 'Some Vague Upload', description: 'random' }, loadContentRuleConfig()).verdict, 'uncertain', 'uncertain stays pending-review under custom config');
  // Deny wins over allow (no official marker involved):
  eq(
    judgeWithConfig({ title: 'gameplay night drive' }, loadContentRuleConfig()).verdict,
    'reject',
    'deny rule wins over allow rule'
  );
  resetContentRuleConfig();
  eq(loadContentRuleConfig().denyPatterns.length, DEFAULT_CONTENT_RULE_CONFIG.denyPatterns.length, 'reset restores defaults');

  console.log('── Language engine ──');
  eq(SUPPORTED_LANGUAGES.length, 9, 'nine supported language filter values');
  ok(languageMatches('Hindi', 'hindi'), 'language exact case-insensitive');
  ok(!languageMatches('Hindi', 'English'), 'language mismatch rejected');
  ok(languageMatches('Tamil', 'Other'), 'Other matches non-listed language');
  ok(!languageMatches('Hindi', 'Other'), 'Other does not match listed language');
  ok(languageMatches('Unknown', 'Unknown'), 'Unknown matches unknown');
  ok(!languageMatches('', 'English'), 'empty language does not match English');
  ok(languageMatches('English', ''), 'empty filter matches everything');

  console.log('── Genre taxonomy suggestions ──');
  const suggestedSlugs = CORE_GENRE_SUGGESTIONS.map((g) => g.slug);
  for (const required of [
    'phonk', 'drift-phonk', 'brazilian-phonk', 'memphis-phonk',
    'aggressive-phonk', 'atmospheric-phonk',
    'hindi-songs', 'english-songs', 'hindi-lo-fi', 'english-lo-fi',
    'hip-hop', 'rap', 'pop', 'rock', 'indie', 'r-and-b',
    'electronic', 'edm', 'house', 'techno', 'ambient', 'instrumental', 'classical', 'other',
  ]) {
    ok(suggestedSlugs.includes(required), `suggestion includes ${required}`);
  }
  eq(new Set(suggestedSlugs).size, suggestedSlugs.length, 'suggestions have unique slugs');
  eq(mapQueryToGenre('techno warehouse mix'), 'techno', 'query techno → techno');
  eq(mapQueryToGenre('deep house set'), 'house', 'query house → house');
  eq(mapQueryToGenre('edm festival'), 'edm', 'query edm → edm');
  eq(mapQueryToGenre('indie pop'), 'indie', 'query indie → indie (before pop)');
  eq(mapQueryToGenre('classical piano'), 'classical', 'query classical → classical');
  eq(mapQueryToGenre('rap cypher'), 'rap', 'query rap → rap');
  eq(mapAudiusGenre('Classical'), 'classical', 'audius classical → classical');
  eq(mapAudiusGenre('Indie'), 'indie', 'audius indie → indie');

  console.log('── Duplicate detection (pure) ──');
  eq(
    normalizeIdentity('Midnight Drift (Official Audio)', 'Some Artist'),
    normalizeIdentity('midnight drift', 'some artist'),
    'identity normalization strips suffixes/case/punctuation'
  );
  ok(identitiesMatch('NEVER TOO MUCH (DRIFT PHONK MUSIC)', 'weaver beats', 'never too much drift phonk music', 'Weaver Beats'), 'identitiesMatch true for equivalent strings');
  ok(!identitiesMatch('Track A', 'Artist X', 'Track B', 'Artist X'), 'different titles do not match');
  const catTrack: Track = {
    ...localTrack,
    id: 'imp-100-abc',
    title: 'Midnight Drift',
    artistName: 'Some Artist',
    sourceProvider: SourceProvider.CREATOR_SUBMISSION,
    externalProviderId: 'sub-1',
    submittedBy: 'admin-uid-1',
  };
  const idMatches = findIdentityMatches('Midnight Drift (Official Audio)', 'Some Artist', [catTrack]);
  eq(idMatches.length, 1, 'findIdentityMatches finds normalized match');
  eq(idMatches[0].trackId, 'imp-100-abc', 'match reports catalogue id');
  const dupGroups = scanCatalogueDuplicates([
    catTrack,
    { ...catTrack, id: 'imp-101-abc', sourceProvider: SourceProvider.AUDIUS, externalProviderId: 'NlV7dpp' },
    { ...catTrack, id: 'imp-102-xyz', title: 'Completely Different Song' },
  ]);
  eq(dupGroups.length, 1, 'scan finds one identity group');
  eq(dupGroups[0].tracks.length, 2, 'group contains both duplicates');
  ok(dupGroups[0].crossProvider, 'mixed providers flagged as cross-provider');
  const flagged = flagDiscoveryDuplicates(
    [
      { title: 'Midnight Drift', artistName: 'Some Artist' },
      { title: 'Midnight Drift', artistName: 'Some Artist' },
      { title: 'Other Song', artistName: 'X' },
    ],
    [catTrack]
  );
  eq(flagged.catalogueMatches.size, 2, 'both identity matches against catalogue flagged');
  eq(flagged.crossProviderIds.size, 2, 'cross-result identity pair flagged (never merged)');
  eq(sourceReferenceFor('audius', 'NlV7dpp'), 'audius:NlV7dpp', 'source reference format');

  console.log('── MusicDiscoveryService (mocked fetch, offline) ──');
  resetYtQuota();
  clearDiscoveryCache();
  clearDiscoveryLog();
  delete (process.env as Record<string, string | undefined>).VITE_YOUTUBE_DATA_API_KEY;

  // Audius-only search through the centralized engine.
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) {
      return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE] });
    }
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc1 = await runDiscovery({ text: 'phonk', providers: ['audius'], limitPerProvider: 5 });
  eq(disc1.outcomes.length, 1, 'single-provider query → one outcome');
  eq(disc1.outcomes[0].ok, true, 'audius outcome ok');
  eq(disc1.items.length, 1, 'engine returns normalized items');
  const d1 = disc1.items[0];
  eq(d1.providerLabel, 'Audius', 'unified item identifies provider');
  eq(d1.track.moderationStatus, 'pending', 'unified item is pending (never auto-approved)');
  eq(d1.availability, 'streamable', 'availability derived from playback mode');
  ok(d1.track.id.startsWith('aud-'), 'unified track keeps discovery id');
  eq(d1.contentVerdict, 'pass', 'verdict carried into unified item');

  // YouTube disconnected → partial failure, Audius unaffected.
  const disc2 = await runDiscovery({ text: 'phonk', providers: ['audius', 'youtube'], limitPerProvider: 5 });
  const ytOutcome = disc2.outcomes.find((o) => o.provider === 'youtube');
  ok(ytOutcome && !ytOutcome.ok && ytOutcome.errorKind === 'not_configured', 'youtube disconnected → honest not_configured outcome');
  ok(disc2.outcomes.find((o) => o.provider === 'audius')?.ok, 'audius still ok when youtube disconnected');
  ok(disc2.warnings.some((w) => w.includes('disconnected')), 'warning surfaced for disconnected provider');
  ok(disc2.items.length >= 1, 'partial results still returned');

  // Configure YouTube → both providers fan out.
  process.env.VITE_YOUTUBE_DATA_API_KEY = 'TEST_KEY_NOT_A_REAL_SECRET';
  resetYtQuota();
  clearDiscoveryCache();
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE] });
    if (url.includes('/youtube/v3/search')) return jsonRes({ items: [YT_SEARCH_ITEM] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc3 = await runDiscovery({ text: 'phonk', providers: ['audius', 'youtube'], limitPerProvider: 5 });
  eq(disc3.outcomes.filter((o) => o.ok).length, 2, 'both providers ok after fan-out');
  eq(disc3.items.length, 2, 'merged results from both providers');
  const labels = disc3.items.map((i) => i.providerLabel).sort();
  eq(labels, ['Audius', 'YouTube'], 'merged items preserve both provider identities');

  // Request deduplication: identical query again → served from cache (no new fetch).
  const fetchCountBefore = fetchCalls.length;
  const disc3again = await runDiscovery({ text: 'phonk', providers: ['audius', 'youtube'], limitPerProvider: 5 });
  eq(fetchCalls.length, fetchCountBefore, 'cached result spends no provider requests');
  eq(disc3again.items.length, disc3.items.length, 'cache returns same item count');

  // Cross-provider same-title pair → both kept, both flagged (never merged).
  clearDiscoveryCache();
  const sameAudius = { ...AUDIUS_TRACK_STREAMABLE, id: 'same1', title: 'Shared Song', user: { id: 'u1', name: 'Same Artist', handle: 'sa' } };
  const sameYt = { ...YT_SEARCH_ITEM, id: { videoId: 'shared01' }, snippet: { ...YT_SEARCH_ITEM.snippet, title: 'Shared Song', channelTitle: 'Same Artist' } };
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [sameAudius] });
    if (url.includes('/youtube/v3/search')) return jsonRes({ items: [sameYt] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc4 = await runDiscovery({ text: 'shared', providers: ['audius', 'youtube'], limitPerProvider: 5 });
  eq(disc4.items.length, 2, 'same title across providers NOT merged');
  ok(disc4.items.every((i) => i.crossProviderDuplicate), 'both flagged as cross-provider duplicate');

  // Genre filter applied by the engine.
  clearDiscoveryCache();
  const otherGenre = {
    ...AUDIUS_TRACK_STREAMABLE,
    id: 'jazz1',
    title: 'Smooth Jazz Night',
    genre: 'Jazz',
    tags: 'jazz',
    description: '',
  };
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE, otherGenre] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc5 = await runDiscovery({ text: 'music', providers: ['audius'], genreSlug: 'phonk', limitPerProvider: 10 });
  ok(disc5.items.every((i) => i.track.genres.some((g) => g.includes('phonk'))), 'genre filter keeps only phonk-family');
  const disc6 = await runDiscovery({ text: 'music', providers: ['audius'], genreSlug: 'other', limitPerProvider: 10 });
  ok(disc6.items.every((i) => i.track.primaryGenre === 'other'), 'genre filter other → non-phonk only');

  // Language filter uses provider/query metadata (inference from query).
  clearDiscoveryCache();
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc7 = await runDiscovery({ text: 'phonk hindi', providers: ['audius'], language: 'Hindi', limitPerProvider: 5 });
  eq(disc7.outcomes[0].ok, true, 'language query runs');
  ok(disc7.items.every((i) => i.track.language === 'Hindi'), 'language filter matches inferred metadata');

  // Content-type filter.
  clearDiscoveryCache();
  const editItem = { ...AUDIUS_TRACK_STREAMABLE, id: 'edit1', title: 'Anime phonk edit', tags: 'phonk,edit,anime' };
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [AUDIUS_TRACK_STREAMABLE, editItem] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc8 = await runDiscovery({ text: 'edit', providers: ['audius'], contentType: 'music_edit' as never, limitPerProvider: 10 });
  ok(disc8.items.length >= 1, 'edit content type filter returns edits');
  ok(disc8.items.every((i) => i.track.contentType === 'music_edit' || i.track.contentType.includes('edit')), 'content type filter applied');

  // Latest sorting by provider publication date.
  clearDiscoveryCache();
  const older = { ...AUDIUS_TRACK_STREAMABLE, id: 'old1', title: 'Older Song', release_date: '2020-01-01' };
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/search')) return jsonRes({ data: [older, AUDIUS_TRACK_STREAMABLE] });
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const disc9 = await runDiscovery({ text: 'song', providers: ['audius'], mode: 'latest', limitPerProvider: 10 });
  eq(disc9.items[0].candidate.publishedAt, '2026-01-05', 'latest mode sorts newest first');

  // Date range filter (client-side for Audius metadata).
  clearDiscoveryCache();
  const disc10 = await runDiscovery({ text: 'song', providers: ['audius'], dateFrom: '2025-01-01', limitPerProvider: 10 });
  ok(disc10.items.every((i) => (i.candidate.publishedAt ?? '') >= '2025-01-01'), 'date-from filter applied');
  const disc11 = await runDiscovery({ text: 'song', providers: ['audius'], dateFrom: '2027-01-01', limitPerProvider: 10 });
  eq(disc11.items.length, 0, 'future date-from excludes everything honestly');

  // Provider failure inside the engine → outcome error, no throw.
  clearDiscoveryCache();
  fetchHandler = () => jsonRes({ error: 'rate' }, 429);
  const disc12 = await runDiscovery({ text: 'x', providers: ['audius'], limitPerProvider: 5 });
  eq(disc12.outcomes[0].ok, false, 'engine survives provider 429');
  eq(disc12.outcomes[0].errorKind, 'rate_limit', 'rate_limit surfaced in outcome');
  eq(disc12.items.length, 0, 'no fabricated items on failure');

  // Activity log written.
  const logEntries = listDiscoveryLog(50);
  ok(logEntries.length > 0, 'discovery activity log recorded');
  ok(logEntries.some((e) => e.mode === 'latest'), 'log includes latest-mode searches');

  // Settings clamps.
  const saved = saveDiscoverySettings({ limitPerProvider: 999, debounceMs: 5 });
  eq(saved.limitPerProvider, 25, 'limit clamped to max 25');
  eq(saved.debounceMs, 150, 'debounce clamped to min 150');
  saveDiscoverySettings({ limitPerProvider: 12, debounceMs: 400 });
  delete (process.env as Record<string, string | undefined>).VITE_YOUTUBE_DATA_API_KEY;
  clearDiscoveryCache();

  console.log('── Catalogue tools: metadata patch + playback verification ──');
  const patch = buildMetadataPatch({
    title: '  New Title  ',
    primaryGenre: 'drift-phonk',
    genres: ['Some Genre!', 'drift-phonk', 'drift-phonk'],
    language: 'Hindi',
    tags: ['a', 'b', 'a'],
  });
  eq(patch.title, 'New Title', 'patch trims title');
  eq(patch.primaryGenre, 'drift-phonk', 'primary genre kept');
  eq(patch.genres, ['drift-phonk', 'some-genre'], 'genres slugified + deduped');
  eq(patch.genres![0], 'drift-phonk', 'primary genre first in genres');
  eq(patch.language, 'Hindi', 'language set');
  eq(patch.tags, ['a', 'b'], 'tags deduped');
  eq(buildMetadataPatch({}), {}, 'empty patch is empty');
  let slugError = false;
  try {
    buildMetadataPatch({ primaryGenre: 'BAD_SLUG' });
  } catch {
    slugError = true;
  }
  ok(slugError, 'invalid primaryGenre slug throws before any write');

  const brokenRef = await verifyPlaybackReference({
    ...localTrack,
    playbackMode: 'unavailable' as never,
  });
  eq(brokenRef.status, 'unsupported', 'unavailable track → unsupported');
  const emptyNative = await verifyPlaybackReference({
    ...localTrack,
    playbackMode: 'native_audio' as never,
    playbackReference: '',
  });
  eq(emptyNative.status, 'broken', 'empty native ref → broken');
  const badExternal = await verifyPlaybackReference({
    ...localTrack,
    playbackMode: 'external_link' as never,
    originalSourceUrl: 'not a url',
  });
  eq(badExternal.status, 'broken', 'invalid external URL → broken');
  const okExternal = await verifyPlaybackReference({
    ...localTrack,
    playbackMode: 'external_link' as never,
    originalSourceUrl: 'https://audius.co/x/y',
  });
  eq(okExternal.status, 'format_only', 'valid https external → format_only (honest CORS limit)');
  const noEmbedId = await verifyPlaybackReference({
    ...localTrack,
    playbackMode: 'embed_video' as never,
    originalSourceUrl: 'https://example.com/no-id',
    playbackReference: 'https://example.com/no-id',
  });
  eq(noEmbedId.status, 'broken', 'embed without video id → broken');
  // Live provider verification (mocked):
  fetchHandler = (url) => {
    if (url.includes('/v1/tracks/NlV7dpp')) return jsonRes({ data: AUDIUS_TRACK_STREAMABLE });
    return jsonRes({ error: 'nope' }, 404);
  };
  const audVerified = await verifyPlaybackReference(localTrack);
  eq(audVerified.status, 'verified', 'audius-backed native ref verified via provider lookup');

  console.log('── Pending import overrides (Step 6) ──');
  const overridden = buildPendingImportDoc('admin-uid-1', a1, {
    primaryGenre: 'drift-phonk',
    language: 'Hindi',
    tags: ['curated', 'manual'],
  });
  eq(overridden.language, 'Hindi', 'import language override applied');
  ok(overridden.tags.includes('curated') && overridden.tags.includes('manual'), 'import tags merged');
  ok(overridden.tags.includes('provider-discovery'), 'existing tags preserved');
  eq(overridden.primaryGenre, 'drift-phonk', 'primary genre override applied');
  eq(overridden.moderationStatus, 'pending', 'overrides never change pending status');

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
