/**
 * Listening-history write policy (pure, no Firestore).
 *
 * Firestore writes are expensive on the free tier, so history recording uses
 * explicit thresholds instead of writing on every playback progress event:
 *
 *  - START:    one record when a track first reaches "playing".
 *  - PROGRESS: at most one progress update per track-play, and only after
 *              ≥ PROGRESS_WRITE_AFTER_SEC of additional playback.
 *  - COMPLETE: one completion write when ≥ COMPLETE_AT_RATIO of the track
 *              has played (or the track ended).
 *
 * Maximum Firestore writes per track play: 3.
 */

export const PROGRESS_WRITE_AFTER_SEC = 20;
export const COMPLETE_AT_RATIO = 0.9;
export const MIN_DURATION_FOR_COMPLETION_SEC = 5;

export interface HistoryWritePlan {
  /** Write the initial record when the track first starts playing. */
  shouldRecordStart: boolean;
  /** Update progress of the in-flight record (throttled). */
  shouldWriteProgress: boolean;
  /** Mark the in-flight record completed. */
  shouldComplete: boolean;
}

/**
 * Decide which history writes are due for the current playback position.
 *
 * @param elapsedSec        seconds played in the current track so far
 * @param durationSec       track duration (0/undefined when unknown)
 * @param started           whether the START record was already written
 * @param lastWrittenSec    elapsed value at the last progress write (0 at start)
 * @param completed         whether completion was already written
 */
export function historyWritePlan(
  elapsedSec: number,
  durationSec: number,
  started: boolean,
  lastWrittenSec: number,
  completed: boolean
): HistoryWritePlan {
  if (!started) {
    return { shouldRecordStart: true, shouldWriteProgress: false, shouldComplete: false };
  }
  if (completed) {
    return { shouldRecordStart: false, shouldWriteProgress: false, shouldComplete: false };
  }

  const elapsed = Math.max(0, elapsedSec);
  const duration = Math.max(0, durationSec);
  const known = duration >= MIN_DURATION_FOR_COMPLETION_SEC;

  const completeNow =
    known && duration > 0 && elapsed >= duration * COMPLETE_AT_RATIO;

  const progressNow =
    !completeNow && elapsed - lastWrittenSec >= PROGRESS_WRITE_AFTER_SEC;

  return {
    shouldRecordStart: false,
    shouldWriteProgress: progressNow,
    shouldComplete: completeNow,
  };
}
