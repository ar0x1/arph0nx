/**
 * Pure queue logic for the universal player.
 *
 * Everything here is side-effect free and unit-tested (scripts/playerTests.ts).
 * Track objects are never cloned or mutated — queue operations move the same
 * references around so provider identity and rights metadata stay intact.
 */

export type RepeatMode = 'off' | 'queue' | 'track';

export const REPEAT_MODES: RepeatMode[] = ['off', 'queue', 'track'];

export function parseRepeatMode(raw: unknown, fallback: RepeatMode = 'off'): RepeatMode {
  return raw === 'queue' || raw === 'track' || raw === 'off' ? raw : fallback;
}

/** Manual next/prev always wraps within the queue (standard player behavior). */
export function stepIndex(length: number, current: number, delta: -1 | 1): number {
  if (length <= 0 || current < 0) return -1;
  return (current + delta + length) % length;
}

/**
 * Where to go when the current track ENDS naturally.
 * Returns the next index, the same index (repeat-track), or null (stop).
 */
export function endedNextIndex(
  length: number,
  current: number,
  repeat: RepeatMode,
  autoAdvance: boolean
): number | null {
  if (length <= 0 || current < 0 || current >= length) return null;
  if (repeat === 'track') return current;
  if (!autoAdvance) return null;
  const nextIdx = current + 1;
  if (nextIdx < length) return nextIdx;
  return repeat === 'queue' ? 0 : null;
}

/** Append a track to the end of the queue. */
export function appendTrack<T>(queue: T[], track: T): T[] {
  return [...queue, track];
}

/** Insert a track directly after the current index ("Play next"). */
export function insertAfterCurrent<T>(queue: T[], currentIndex: number, track: T): T[] {
  const at = currentIndex >= 0 && currentIndex < queue.length ? currentIndex + 1 : queue.length;
  const next = [...queue];
  next.splice(at, 0, track);
  return next;
}

/** Remove a queue entry by index (never the currently playing one — caller guards). */
export function removeAt<T>(queue: T[], index: number): T[] {
  if (index < 0 || index >= queue.length) return queue;
  return queue.filter((_, i) => i !== index);
}

/**
 * Move a queue entry from one position to another, returning the new array
 * and the corrected index of the currently playing track.
 */
export function moveItemFrom<T>(
  queue: T[],
  from: number,
  to: number,
  currentIndex: number
): { queue: T[]; currentIndex: number } {
  if (from < 0 || from >= queue.length) return { queue, currentIndex };
  const target = Math.min(Math.max(to, 0), queue.length - 1);
  if (from === target) return { queue, currentIndex };
  const next = [...queue];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);

  let nextCurrent = currentIndex;
  if (from === currentIndex) {
    nextCurrent = target; // moving the current track keeps it current
  } else if (from < currentIndex && target >= currentIndex) {
    nextCurrent = currentIndex - 1;
  } else if (from > currentIndex && target <= currentIndex) {
    nextCurrent = currentIndex + 1;
  }
  return { queue: next, currentIndex: nextCurrent };
}

/**
 * Shuffle the queue while keeping the currently playing track at its index.
 * Fisher–Yates over every position except the current one.
 */
export function shuffleKeepingCurrent<T>(queue: T[], currentIndex: number): T[] {
  if (queue.length <= 2) return [...queue];
  const result = [...queue];
  const current = currentIndex >= 0 && currentIndex < queue.length ? currentIndex : -1;
  const indices = result.map((_, i) => i).filter((i) => i !== current);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = indices[i];
    const b = indices[j];
    const tmp = result[a];
    result[a] = result[b];
    result[b] = tmp;
  }
  return result;
}

/**
 * Shuffle a freshly loaded queue (shuffle preference) while keeping the
 * intended start track present (its index moves — callers locate it).
 */
export function shuffleNewQueue<T>(
  tracks: T[],
  startIndex: number
): { tracks: T[]; startIndex: number } {
  if (tracks.length <= 2) return { tracks: [...tracks], startIndex };
  const startTrack = tracks[startIndex];
  const others = tracks.filter((_, i) => i !== startIndex);
  const shuffled = [...others];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  const insertAt = Math.floor(Math.random() * (shuffled.length + 1));
  shuffled.splice(insertAt, 0, startTrack);
  return { tracks: shuffled, startIndex: insertAt };
}

export function clampIndex(index: number, length: number): number {
  if (length <= 0) return -1;
  if (index < 0) return -1;
  return Math.min(index, length - 1);
}
