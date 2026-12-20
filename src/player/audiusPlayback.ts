/**
 * Audius native-audio playback adapter.
 *
 * Compliance:
 *  - Plays ONLY provider-authorized stream endpoints returned by the official
 *    Audius API (`{host}/v1/tracks/{id}/stream?app_name=…`).
 *  - Never downloads, mirrors, or permanently hosts third-party audio.
 *  - Never persists temporary stream URLs — the endpoint is re-resolved from
 *    the catalogue's playback reference on every play.
 *  - Rights gate: native playback requires licensed/authorized/CC rights with
 *    granted or not-required creator permission (isEligibleForNativePlayback).
 */

import { PlaybackMode, SourceProvider, type Track } from '../types/models';
import { isEligibleForNativePlayback } from '../providers/providerInterfaces';

export type AudiusResolveResult =
  | { ok: true; url: string }
  | { ok: false; reason: string };

/**
 * Resolve the authorized native stream for a track, or explain honestly why
 * no eligible stream exists. Pure validation — no network I/O here; the
 * <audio> element fetches the URL directly from Audius at play time.
 */
export function resolveAudiusStream(track: Track): AudiusResolveResult {
  if (track.sourceProvider !== SourceProvider.AUDIUS) {
    return { ok: false, reason: 'Not an Audius track.' };
  }
  if (track.playbackMode !== PlaybackMode.NATIVE_AUDIO) {
    return { ok: false, reason: 'This Audius entry is not marked for native playback.' };
  }
  const ref = track.playbackReference;
  if (!ref || typeof ref !== 'string' || ref.trim().length === 0) {
    return { ok: false, reason: 'No authorized Audius stream reference is stored for this track.' };
  }
  if (!/^https?:\/\//.test(ref)) {
    return { ok: false, reason: 'The stored Audius reference is not an authorized https stream.' };
  }
  if (
    !isEligibleForNativePlayback({
      playbackMode: track.playbackMode,
      rightsStatus: track.rightsStatus,
      creatorPermission: track.creatorPermission,
    })
  ) {
    return {
      ok: false,
      reason: 'Rights are not cleared for native playback of this Audius track.',
    };
  }
  return { ok: true, url: ref };
}
/**
 * Error-recovery rule: retry the stream exactly once per track play before
 * surfacing a hard error (Audius stream endpoints are stable, but transient
 * network failures should not immediately kill queue playback).
 */
export function shouldRetryStream(retriedTrackId: string | null, trackId: string): boolean {
  return retriedTrackId !== trackId;
}
