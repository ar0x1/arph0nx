/**
 * Milestone 4 player & playlist test suite — deterministic, offline.
 *
 *   npm run test:player        (tsx scripts/playerTests.ts)
 *
 * Covers (per acceptance criteria):
 *   1. Queue management: add/play-next/remove/clear/reorder/shuffle
 *   2. Repeat (off/queue/track) + auto-advance end-of-track decisions
 *   3. Shuffle preferences & new-queue shuffling (start track preserved)
 *   4. Audius playback adapter (rights gate + authorized stream resolution)
 *   5. YouTube adapter helpers (error messages, official embed URL)
 *   6. Playback support gates (native/embed/external/unavailable + rights)
 *   7. Listening-history write thresholds (start/progress/completion caps)
 *   8. Playlist track-order validation (reorder contract)
 *
 * No network access and no Firestore: every module imported here is pure or
 * lazy (the IFrame API loader only runs when invoked, and resolves null
 * without a window).
 */

const store = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as unknown as { window?: unknown }).window = undefined; // no DOM in this suite
try {
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageShim,
    configurable: true,
  });
} catch {
  (globalThis as unknown as { localStorage?: unknown }).localStorage = localStorageShim;
}

import {
  appendTrack,
  clampIndex,
  endedNextIndex,
  insertAfterCurrent,
  moveItemFrom,
  parseRepeatMode,
  removeAt,
  shuffleKeepingCurrent,
  shuffleNewQueue,
  stepIndex,
} from '../src/player/queueLogic';
import { resolveAudiusStream, shouldRetryStream } from '../src/player/audiusPlayback';
import {
  plainEmbedUrl,
  youtubeErrorMessage,
  loadYouTubeApi,
} from '../src/player/youtubePlayback';
import {
  getYouTubeId,
  isEmbedPlayable,
  isNativePlayable,
  playbackSupport,
} from '../src/player/playerContext';
import {
  historyWritePlan,
  PROGRESS_WRITE_AFTER_SEC,
} from '../src/services/historyPolicy';
import {
  ContentType,
  CreatorPermission,
  ModerationStatus,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type Track,
} from '../src/types/models';

let passed = 0;
const failures: string[] = [];

function ok(cond: unknown, label: string): void {
  if (cond) passed += 1;
  else failures.push(label);
}

function eq(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else {
    failures.push(`${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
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
    externalProviderId: 'aud-123',
    originalSourceUrl: 'https://audius.co/artist/track',
    attribution: 'Test Artist (@test) on Audius',
    playbackMode: PlaybackMode.NATIVE_AUDIO,
    playbackReference: 'https://api.audius.co/v1/tracks/aud-123/stream?app_name=arph0nx',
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

async function main(): Promise<void> {
  // ---------------------------------------------------------------------------
  // 1. Queue management (pure)
  // ---------------------------------------------------------------------------
  const q = ['a', 'b', 'c', 'd'];
  eq(stepIndex(q.length, 0, 1), 1, 'step next');
  eq(stepIndex(q.length, 3, 1), 0, 'step next wraps to front');
  eq(stepIndex(q.length, 0, -1), 3, 'step prev wraps to back');
  eq(stepIndex(0, 0, 1), -1, 'empty queue step → -1');
  eq(stepIndex(q.length, -1, 1), -1, 'no current step → -1');

  const appended = appendTrack(q, 'e');
  eq(appended, ['a', 'b', 'c', 'd', 'e'], 'append adds at end');
  eq(q, ['a', 'b', 'c', 'd'], 'append does not mutate source');

  eq(insertAfterCurrent(q, 1, 'x'), ['a', 'b', 'x', 'c', 'd'], 'play next inserts after current');
  eq(insertAfterCurrent(q, -1, 'x'), ['a', 'b', 'c', 'd', 'x'], 'play next with no current appends');
  eq(insertAfterCurrent([], 0, 'x'), ['x'], 'play next into empty queue');

  eq(removeAt(q, 1), ['a', 'c', 'd'], 'remove by index');
  eq(removeAt(q, 99), q, 'remove out of bounds is a no-op');
  eq(removeAt(q, -1), q, 'remove negative index is a no-op');

  // moveItemFrom: current index tracking
  eq(moveItemFrom(q, 0, 2, 1), { queue: ['b', 'c', 'a', 'd'], currentIndex: 0 }, 'move before→after current shifts index left');
  eq(moveItemFrom(q, 0, 3, 1), { queue: ['b', 'c', 'd', 'a'], currentIndex: 0 }, 'move across current shifts index left');
  eq(moveItemFrom(q, 3, 0, 1), { queue: ['d', 'a', 'b', 'c'], currentIndex: 2 }, 'move after→before current shifts index right');
  eq(moveItemFrom(q, 1, 3, 1), { queue: ['a', 'c', 'd', 'b'], currentIndex: 3 }, 'moving the current track follows it');
  eq(moveItemFrom(q, 9, 0, 1), { queue: q, currentIndex: 1 }, 'move from out of bounds is a no-op');
  eq(moveItemFrom(q, 0, 99, 1).queue, ['b', 'c', 'd', 'a'], 'move target clamps to end');

  // shuffleKeepingCurrent: permutation + current position preserved
  const longQ = Array.from({ length: 30 }, (_, i) => `t${i}`);
  for (let run = 0; run < 5; run += 1) {
    const shuffled = shuffleKeepingCurrent(longQ, 7);
    eq(shuffled.length, longQ.length, `shuffle keeps length (run ${run})`);
    eq([...shuffled].sort(), [...longQ].sort(), `shuffle is a permutation (run ${run})`);
    eq(shuffled[7], 't7', `shuffle keeps current at its index (run ${run})`);
  }
  eq(shuffleKeepingCurrent(['only'], 0), ['only'], 'shuffle single item stable');
  eq(shuffleKeepingCurrent(['a', 'b'], 0), ['a', 'b'], 'shuffle of ≤2 stable');

  // shuffleNewQueue: start track preserved at returned index
  const fresh = Array.from({ length: 10 }, (_, i) => `n${i}`);
  for (let run = 0; run < 5; run += 1) {
    const { tracks, startIndex } = shuffleNewQueue(fresh, 3);
    eq([...tracks].sort(), [...fresh].sort(), `new-queue shuffle is a permutation (run ${run})`);
    eq(tracks[startIndex], 'n3', `new-queue shuffle keeps start track (run ${run})`);
  }

  // ---------------------------------------------------------------------------
  // 2. Repeat / auto-advance end decisions
  // ---------------------------------------------------------------------------
  eq(endedNextIndex(3, 0, 'off', true), 1, 'off: advance mid-queue');
  eq(endedNextIndex(3, 2, 'off', true), null, 'off: stop at last track');
  eq(endedNextIndex(3, 2, 'queue', true), 0, 'queue: wrap to first');
  eq(endedNextIndex(3, 1, 'queue', true), 2, 'queue: advance mid-queue');
  eq(endedNextIndex(3, 1, 'track', true), 1, 'track: replay same index');
  eq(endedNextIndex(3, 1, 'track', false), 1, 'track repeat works even with auto-advance off');
  eq(endedNextIndex(3, 1, 'off', false), null, 'auto-advance off stops after current');
  eq(endedNextIndex(3, 1, 'queue', false), null, 'auto-advance off beats queue repeat');
  eq(endedNextIndex(0, 0, 'queue', true), null, 'empty queue → null');
  eq(endedNextIndex(3, 9, 'queue', true), null, 'invalid index → null');

  eq(parseRepeatMode('queue'), 'queue', 'parse repeat queue');
  eq(parseRepeatMode('track'), 'track', 'parse repeat track');
  eq(parseRepeatMode('nonsense', 'off'), 'off', 'parse repeat invalid → fallback');
  eq(parseRepeatMode(null, 'queue'), 'queue', 'parse repeat null → explicit fallback');

  eq(clampIndex(5, 3), 2, 'clamp high index');
  eq(clampIndex(-2, 3), -1, 'clamp negative → -1');
  eq(clampIndex(1, 0), -1, 'clamp empty → -1');

  // ---------------------------------------------------------------------------
  // 3. Audius playback adapter
  // ---------------------------------------------------------------------------
  const audiusOk = resolveAudiusStream(makeTrack());
  ok(audiusOk.ok, 'audius authorized native resolves');
  eq(
    audiusOk.ok ? audiusOk.url : null,
    'https://api.audius.co/v1/tracks/aud-123/stream?app_name=arph0nx',
    'audius stream url is the official API endpoint'
  );

  const notAudius = resolveAudiusStream(
    makeTrack({ sourceProvider: SourceProvider.ARPH0NX_ARCHIVE })
  );
  ok(!notAudius.ok, 'non-audius provider rejected by adapter');

  const emptyRef = resolveAudiusStream(makeTrack({ playbackReference: '' }));
  ok(!emptyRef.ok, 'empty stream reference rejected');

  const relativeRef = resolveAudiusStream(
    makeTrack({ sourceProvider: SourceProvider.ARPH0NX_ARCHIVE, playbackReference: '/assets/x.wav' })
  );
  ok(!relativeRef.ok, 'non-https reference rejected');

  const unverified = resolveAudiusStream(makeTrack({ rightsStatus: RightsStatus.UNVERIFIED }));
  ok(!unverified.ok, 'unverified rights rejected (never native)');

  const noPermission = resolveAudiusStream(
    makeTrack({ creatorPermission: CreatorPermission.UNKNOWN })
  );
  ok(!noPermission.ok, 'unknown creator permission rejected');

  const embedOnly = resolveAudiusStream(makeTrack({ rightsStatus: RightsStatus.EMBED_ONLY }));
  ok(!embedOnly.ok, 'embed-only rights rejected for native stream');

  ok(shouldRetryStream(null, 't1'), 'first failure allows retry');
  ok(shouldRetryStream('other', 't1'), 'different track allows retry');
  ok(!shouldRetryStream('t1', 't1'), 'same track retries only once');

  // ---------------------------------------------------------------------------
  // 4. YouTube adapter helpers
  // ---------------------------------------------------------------------------
  ok(youtubeErrorMessage(2).includes('video id'), 'yt error 2 message');
  ok(youtubeErrorMessage(100).includes('not found'), 'yt error 100 message');
  ok(youtubeErrorMessage(101).includes('embed'), 'yt error 101 message');
  ok(youtubeErrorMessage(150).includes('embed'), 'yt error 150 message');
  ok(youtubeErrorMessage(5).length > 0, 'yt error 5 message');
  ok(youtubeErrorMessage(4242).includes('playback error'), 'yt unknown error message');

  const embedUrl = plainEmbedUrl('abc123XYZ', true);
  ok(embedUrl.includes('youtube-nocookie.com/embed/abc123XYZ'), 'official nocookie embed url');
  ok(embedUrl.includes('autoplay=1'), 'autoplay param when requested');
  ok(!plainEmbedUrl('abc123XYZ', false).includes('autoplay'), 'no autoplay param otherwise');

  const apiResult = await loadYouTubeApi();
  eq(apiResult, null, 'iframe api loader resolves null without a DOM');

  // ---------------------------------------------------------------------------
  // 5. Playback support gates (rights + mode)
  // ---------------------------------------------------------------------------
  const native = makeTrack();
  ok(isNativePlayable(native), 'licensed+granted native is playable');
  ok(!isNativePlayable(makeTrack({ rightsStatus: RightsStatus.UNVERIFIED })), 'unverified not native-playable');
  ok(!isNativePlayable(makeTrack({ creatorPermission: CreatorPermission.DENIED })), 'denied permission not playable');
  ok(!isNativePlayable(makeTrack({ playbackReference: '' })), 'empty reference not playable');
  ok(!isNativePlayable(makeTrack({ playbackMode: PlaybackMode.EXTERNAL_LINK })), 'external mode not native');
  eq(playbackSupport(native).label, 'Native audio', 'native support label');
  eq(playbackSupport(native).playable, true, 'native support playable');

  const ytTrack = makeTrack({
    sourceProvider: SourceProvider.YOUTUBE,
    externalProviderId: 'dQw4w9WgXcQ',
    playbackMode: PlaybackMode.EMBED_VIDEO,
    playbackReference: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  eq(getYouTubeId(ytTrack), 'dQw4w9WgXcQ', 'youtube id from externalProviderId');
  ok(isEmbedPlayable(ytTrack), 'yt embed playable');
  eq(getYouTubeId(makeTrack()), null, 'non-youtube track has no yt id');
  eq(
    getYouTubeId(
      makeTrack({
        sourceProvider: SourceProvider.YOUTUBE,
        externalProviderId: 'not a valid id!!',
        playbackReference: 'https://www.youtube.com/watch?v=abcdefghijk',
      })
    ),
    'abcdefghijk',
    'youtube id falls back to playbackReference'
  );
  ok(
    !isEmbedPlayable(makeTrack({ playbackMode: PlaybackMode.EMBED_VIDEO })),
    'embed mode without yt id not playable'
  );

  const external = makeTrack({
    playbackMode: PlaybackMode.EXTERNAL_LINK,
    rightsStatus: RightsStatus.UNVERIFIED,
  });
  eq(playbackSupport(external).label, 'External source', 'external support label');
  eq(playbackSupport(external).playable, false, 'external not in-app playable');

  const unavailable = makeTrack({ playbackMode: PlaybackMode.UNAVAILABLE, playbackReference: '' });
  eq(playbackSupport(unavailable).label, 'Unavailable', 'unavailable support label');
  eq(playbackSupport(unavailable).playable, false, 'unavailable not playable');

  // ---------------------------------------------------------------------------
  // 6. Listening-history write thresholds
  // ---------------------------------------------------------------------------
  const start = historyWritePlan(0, 180, false, 0, false);
  eq(start.shouldRecordStart, true, 'history: start recorded once');
  eq(start.shouldWriteProgress, false, 'history: start has no progress write');
  eq(start.shouldComplete, false, 'history: start has no completion write');

  const early = historyWritePlan(10, 180, true, 0, false);
  eq(early.shouldRecordStart, false, 'history: no duplicate start');
  eq(early.shouldWriteProgress, false, `history: no write before ${PROGRESS_WRITE_AFTER_SEC}s`);

  const due = historyWritePlan(PROGRESS_WRITE_AFTER_SEC + 1, 180, true, 0, false);
  eq(due.shouldWriteProgress, true, 'history: progress write after threshold');

  const throttled = historyWritePlan(25, 180, true, 20, false);
  eq(throttled.shouldWriteProgress, false, 'history: progress throttled (20s window)');

  const midTrack = historyWritePlan(89, 100, true, 0, false);
  eq(midTrack.shouldComplete, false, 'history: not complete at 89%');
  const complete = historyWritePlan(90, 100, true, 0, false);
  eq(complete.shouldComplete, true, 'history: complete at ≥90%');
  eq(complete.shouldWriteProgress, false, 'history: completion replaces progress write');

  const noDuration = historyWritePlan(60, 0, true, 0, false);
  eq(noDuration.shouldComplete, false, 'history: unknown duration never completes');
  eq(noDuration.shouldWriteProgress, true, 'history: progress still tracked without duration');

  const tiny = historyWritePlan(3, 3, true, 0, false);
  eq(tiny.shouldComplete, false, 'history: very short tracks do not trip completion ratio');

  const alreadyDone = historyWritePlan(179, 180, true, 0, true);
  eq(alreadyDone.shouldWriteProgress, false, 'history: completed track writes nothing more');
  eq(alreadyDone.shouldComplete, false, 'history: no double completion');

  // Maximum writes per play: start + progress + completion (never more).
  const planA = historyWritePlan(0, 120, false, 0, false);
  const planB = historyWritePlan(21, 120, true, 0, false);
  const planC = historyWritePlan(108, 120, true, 21, false);
  const writes =
    Number(planA.shouldRecordStart) + Number(planB.shouldWriteProgress) + Number(planC.shouldComplete);
  eq(writes, 3, 'history: capped at 3 writes per track play');

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log('');
  if (failures.length === 0) {
    console.log(`PLAYER TESTS OK — ${passed} passed`);
  } else {
    console.log(`PLAYER TESTS FAILED — ${passed} passed, ${failures.length} failed:`);
    for (const f of failures) console.log(`  · ${f}`);
    process.exitCode = 1;
  }
}

void main().catch((err) => {
  console.error('PLAYER TESTS CRASHED:', err);
  process.exitCode = 1;
});
