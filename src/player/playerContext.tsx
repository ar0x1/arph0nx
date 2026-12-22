/**
 * Universal player state for arph0nx — single centralized playback layer.
 *
 * Playback rules (zero-budget / compliance):
 * - native_audio  → played through a single shared <audio> element
 *                   (authorized Audius stream endpoints only; one retry on
 *                   transient failure, then an honest error).
 * - embed_video   → official YouTube IFrame Player API with graceful
 *                   fallback to the official nocookie embed. No scraping,
 *                   no extracted media, no ad bypass.
 * - external_link → honest "open source" state, never a fabricated stream URL.
 * - unavailable   → honest "no authorized stream" state.
 *
 * Queue, repeat, shuffle, mute, expanded-player state, and keyboard controls
 * all live here (pure helpers in ./queueLogic.ts), so playback survives
 * navigation between sections and there is never more than one active
 * playback instance.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { PlaybackMode, SourceProvider, type Track } from '../types/models';
import { isEligibleForNativePlayback } from '../providers/providerInterfaces';
import {
  appendTrack,
  endedNextIndex,
  insertAfterCurrent,
  moveItemFrom,
  parseRepeatMode,
  removeAt,
  shuffleKeepingCurrent,
  shuffleNewQueue,
  stepIndex,
  type RepeatMode,
} from './queueLogic';
import { resolveAudiusStream, shouldRetryStream } from './audiusPlayback';
import { YouTubeController, youtubeErrorMessage } from './youtubePlayback';

export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'unsupported'
  | 'error';

export interface PlayOptions {
  queue?: Track[];
  source?: string;
  /** Resume playback from this position (seconds) once metadata is ready. */
  resumeAt?: number;
}

interface PlayerContextValue {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  status: PlaybackStatus;
  errorMessage: string | null;
  elapsed: number;
  duration: number;
  volume: number;
  muted: boolean;
  source: string | null;
  embedActive: boolean;
  embedControllable: boolean;
  autoAdvance: boolean;
  repeatMode: RepeatMode;
  shufflePref: boolean;
  expanded: boolean;
  autoExpand: boolean;
  playTrack: (track: Track, options?: PlayOptions) => void;
  playQueue: (tracks: Track[], startIndex: number, source: string) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  setAutoAdvance: (value: boolean) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setShufflePref: (value: boolean) => void;
  setExpanded: (value: boolean) => void;
  setAutoExpand: (value: boolean) => void;
  addToQueue: (tracks: Track | Track[]) => number;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => boolean;
  clearQueue: () => void;
  moveQueueItem: (from: number, to: number) => void;
  shuffleQueueNow: () => void;
  closeEmbed: () => void;
  attachEmbedHost: (el: HTMLElement | null) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

const VOLUME_KEY = 'arph0nx.volume';
const AUTO_ADVANCE_KEY = 'arph0nx.autoAdvance';
const REPEAT_KEY = 'arph0nx.repeatMode';
const SHUFFLE_KEY = 'arph0nx.shufflePref';
const AUTO_EXPAND_KEY = 'arph0nx.autoExpand';

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private modes — non-blocking.
  }
}

function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    if (!raw) return 0.8;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
  } catch {
    return 0.8;
  }
}

function readStoredRepeat(): RepeatMode {
  try {
    return parseRepeatMode(window.localStorage.getItem(REPEAT_KEY), 'off');
  } catch {
    return 'off';
  }
}

/** YouTube video id from a track, when the provider and id line up. */
export function getYouTubeId(track: Track): string | null {
  if (track.sourceProvider !== SourceProvider.YOUTUBE) return null;
  const id = track.externalProviderId.trim();
  if (/^[A-Za-z0-9_-]{6,20}$/.test(id)) return id;
  const match = track.playbackReference.match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
  return match ? match[1] : null;
}

export function isEmbedPlayable(track: Track): boolean {
  return track.playbackMode === PlaybackMode.EMBED_VIDEO && getYouTubeId(track) !== null;
}

export function isNativePlayable(track: Track): boolean {
  const ref = track.playbackReference;
  return (
    track.playbackMode === PlaybackMode.NATIVE_AUDIO &&
    typeof ref === 'string' &&
    ref.length > 0 &&
    // Authorized direct sources: https URLs or project-owned root-relative assets.
    (/^https?:\/\//.test(ref) || ref.startsWith('/')) &&
    // Rights gate: licensed/CC content with granted or platform-not-required
    // permission. Unverified native sources are honestly unsupported.
    isEligibleForNativePlayback({
      playbackMode: track.playbackMode,
      rightsStatus: track.rightsStatus,
      creatorPermission: track.creatorPermission,
    })
  );
}

export function playbackSupport(track: Track): {
  playable: boolean;
  label: string;
  detail: string;
} {
  if (isNativePlayable(track)) {
    return { playable: true, label: 'Native audio', detail: 'Authorized direct audio stream.' };
  }
  if (isEmbedPlayable(track)) {
    return { playable: true, label: 'Official embed', detail: 'Official provider embed player.' };
  }
  if (track.playbackMode === PlaybackMode.EXTERNAL_LINK) {
    return {
      playable: false,
      label: 'External source',
      detail: 'No authorized in-app stream — open the original source instead.',
    };
  }
  return {
    playable: false,
    label: 'Unavailable',
    detail: 'Metadata-only entry — no authorized stream is available for this track.',
  };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [isPlaying, setIsPlaying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState<number>(() =>
    typeof window === 'undefined' ? 0.8 : readStoredVolume()
  );
  const [muted, setMuted] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [embedActive, setEmbedActive] = useState(false);
  const [embedControllable, setEmbedControllable] = useState(false);
  const [autoAdvance, setAutoAdvanceState] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : readStoredBool(AUTO_ADVANCE_KEY, true)
  );
  const [repeatMode, setRepeatModeState] = useState<RepeatMode>(() =>
    typeof window === 'undefined' ? 'off' : readStoredRepeat()
  );
  const [shufflePref, setShufflePrefState] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readStoredBool(SHUFFLE_KEY, false)
  );
  const [expanded, setExpandedState] = useState(false);
  const [autoExpand, setAutoExpandState] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readStoredBool(AUTO_EXPAND_KEY, false)
  );
  const [embedHost, setEmbedHost] = useState<HTMLElement | null>(null);

  // Mirror of state for use inside long-lived audio event listeners.
  const mirrorRef = useRef({
    queue,
    queueIndex,
    autoAdvance,
    repeatMode,
    status,
    elapsed,
    duration,
  });
  useEffect(() => {
    mirrorRef.current = {
      queue,
      queueIndex,
      autoAdvance,
      repeatMode,
      status,
      elapsed,
      duration,
    };
  }, [queue, queueIndex, autoAdvance, repeatMode, status, elapsed, duration]);

  const startTrackRef = useRef<(track: Track) => void>(() => undefined);
  const skipAfterFailureRef = useRef<(reason: string) => void>(() => undefined);
  const togglePlayRef = useRef<() => void>(() => undefined);
  const seekRef = useRef<(seconds: number) => void>(() => undefined);
  const nextRef = useRef<() => void>(() => undefined);
  const prevRef = useRef<() => void>(() => undefined);
  const toggleMuteRef = useRef<() => void>(() => undefined);

  // Track ids already attempted in this playback session — failure recovery
  // skips unattempted tracks only, preventing infinite skip loops.
  const attemptedRef = useRef<Set<string>>(new Set());

  // One-shot resume position for the track it was set for (Continue Listening).
  const pendingSeekRef = useRef<{ trackId: string; at: number } | null>(null);

  const ytControllerRef = useRef<YouTubeController>(new YouTubeController());
  const retriedAudioRef = useRef<string | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.muted = muted;
    }
    if (ytControllerRef.current.isControllable()) {
      ytControllerRef.current.setVolume(volume);
      ytControllerRef.current.mute(muted);
    }
  }, [volume, muted]);

  const setVolume = useCallback((value: number) => {
    const v = Math.min(1, Math.max(0, value));
    setVolumeState(v);
    writeStored(VOLUME_KEY, String(v));
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((m) => !m);
  }, []);

  const setAutoAdvance = useCallback((value: boolean) => {
    setAutoAdvanceState(value);
    writeStored(AUTO_ADVANCE_KEY, String(value));
  }, []);

  const setRepeatMode = useCallback((mode: RepeatMode) => {
    setRepeatModeState(mode);
    writeStored(REPEAT_KEY, mode);
  }, []);

  const setShufflePref = useCallback((value: boolean) => {
    setShufflePrefState(value);
    writeStored(SHUFFLE_KEY, String(value));
  }, []);

  const setExpanded = useCallback((value: boolean) => {
    setExpandedState(value);
  }, []);

  const setAutoExpand = useCallback((value: boolean) => {
    setAutoExpandState(value);
    writeStored(AUTO_EXPAND_KEY, String(value));
  }, []);

  const stopCurrent = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (ytControllerRef.current.isControllable() || ytControllerRef.current.getVideoId()) {
      ytControllerRef.current.destroy();
      setEmbedControllable(false);
    }
    setEmbedActive(false);
    setIsPlaying(false);
    setElapsed(0);
  }, []);

  const skipAfterFailure = useCallback(
    (reason: string) => {
      if (!mirrorRef.current.autoAdvance) return;
      const { queue: q, queueIndex: idx } = mirrorRef.current;
      if (q.length < 2 || idx < 0) return;
      for (let step = 1; step <= q.length; step += 1) {
        const ni = (idx + step) % q.length;
        const t = q[ni];
        if (!t || attemptedRef.current.has(t.id)) continue;
        setErrorMessage(`${reason} — skipped to the next track.`);
        stopCurrent();
        setQueueIndex(ni);
        setCurrentTrack(t);
        startTrackRef.current(t);
        return;
      }
      // Everything was already tried — leave the honest error on screen.
    },
    [stopCurrent]
  );
  skipAfterFailureRef.current = skipAfterFailure;

  const handleEmbedFailure = useCallback(
    (message: string) => {
      setStatus('error');
      setIsPlaying(false);
      setErrorMessage(message);
      skipAfterFailureRef.current(message);
    },
    []
  );

  const startTrack = useCallback(
    (track: Track) => {
      const support = playbackSupport(track);
      setErrorMessage(null);
      setElapsed(0);
      setDuration(track.durationSec && track.durationSec > 0 ? track.durationSec : 0);
      attemptedRef.current.add(track.id);
      retriedAudioRef.current = null;
      if (pendingSeekRef.current && pendingSeekRef.current.trackId !== track.id) {
        pendingSeekRef.current = null; // stale resume from another track
      }

      if (isNativePlayable(track)) {
        // Audius tracks go through the Audius playback adapter (rights gate +
        // authorized stream endpoint). Project-owned archive assets play
        // directly from their root-relative source.
        let streamUrl = track.playbackReference;
        if (track.sourceProvider === SourceProvider.AUDIUS) {
          const resolved = resolveAudiusStream(track);
          if (!resolved.ok) {
            stopCurrent();
            setStatus('unsupported');
            setIsPlaying(false);
            setErrorMessage(resolved.reason);
            skipAfterFailureRef.current(resolved.reason);
            return;
          }
          streamUrl = resolved.url;
        }

        setEmbedActive(false);
        const audio = audioRef.current;
        if (!audio) {
          setStatus('error');
          setErrorMessage('Audio engine unavailable in this browser.');
          return;
        }
        setStatus('loading');
        audio.src = streamUrl;
        audio.volume = volume;
        audio.muted = muted;
        void audio
          .play()
          .then(() => {
            setStatus('playing');
            setIsPlaying(true);
          })
          .catch((err: unknown) => {
            setStatus('error');
            setIsPlaying(false);
            setErrorMessage(
              err instanceof DOMException && err.name === 'NotAllowedError'
                ? 'Browser blocked audio start — press play to begin.'
                : 'Could not start authorized audio for this track.'
            );
          });
        return;
      }

      if (isEmbedPlayable(track)) {
        stopCurrent();
        setEmbedActive(true);
        setStatus('loading'); // real loading until the official player reports ready
        setIsPlaying(true);
        return;
      }

      // Honest unsupported state — never fabricate a stream URL.
      stopCurrent();
      setStatus('unsupported');
      setIsPlaying(false);
      setErrorMessage(support.detail);
      skipAfterFailureRef.current(support.detail);
    },
    [stopCurrent, volume, muted]
  );

  useEffect(() => {
    startTrackRef.current = startTrack;
  }, [startTrack]);

  const togglePlay = useCallback(() => {
    const track = currentTrack;
    if (!track) return;

    if (isNativePlayable(track)) {
      const audio = audioRef.current;
      if (!audio || !audio.getAttribute('src')) {
        startTrackRef.current(track);
        return;
      }
      if (audio.paused) {
        setStatus('loading');
        void audio
          .play()
          .then(() => {
            setStatus('playing');
            setIsPlaying(true);
            setErrorMessage(null);
          })
          .catch(() => {
            setStatus('error');
            setErrorMessage('Could not resume authorized audio.');
          });
      } else {
        audio.pause();
        setStatus('paused');
        setIsPlaying(false);
      }
      return;
    }

    if (isEmbedPlayable(track)) {
      if (!embedActive) {
        // Restart the official player for this track.
        startTrackRef.current(track);
        return;
      }
      const controller = ytControllerRef.current;
      if (controller.isControllable()) {
        // Official IFrame API: real pause/resume (state events update UI).
        if (isPlaying) controller.pause();
        else controller.play();
        return;
      }
      // Fallback embed: no programmatic pause — unmount (stop) honestly.
      setEmbedActive(false);
      setIsPlaying(false);
      setStatus('paused');
      return;
    }

    // Unsupported: keep the honest state visible.
    setErrorMessage(playbackSupport(track).detail);
  }, [currentTrack, embedActive, isPlaying]);

  useEffect(() => {
    togglePlayRef.current = togglePlay;
  }, [togglePlay]);

  const beginTrack = useCallback(
    (
      track: Track,
      nextQueue: Track[],
      nextIndex: number,
      src: string | null,
      resetAttempted = true
    ) => {
      stopCurrent();
      if (resetAttempted) attemptedRef.current = new Set();
      setQueue(nextQueue);
      setQueueIndex(nextIndex);
      setCurrentTrack(track);
      if (src !== null) setSource(src);
      startTrackRef.current(track);
    },
    [stopCurrent]
  );

  const playTrack = useCallback(
    (track: Track, options: PlayOptions = {}) => {
      const sameTrack = currentTrack?.id === track.id;
      if (sameTrack) {
        if (options.queue) setQueue(options.queue);
        if (options.source) setSource(options.source);
        if (status === 'unsupported' || status === 'error') {
          startTrackRef.current(track);
          return;
        }
        togglePlay();
        return;
      }

      let nextQueue = options.queue ?? [];
      let nextIndex = nextQueue.findIndex((t) => t.id === track.id);
      if (nextIndex === -1) {
        nextQueue = [track];
        nextIndex = 0;
      }
      pendingSeekRef.current =
        typeof options.resumeAt === 'number' && options.resumeAt > 0
          ? { trackId: track.id, at: options.resumeAt }
          : null;
      beginTrack(track, nextQueue, nextIndex, options.source ?? null);
      if (autoExpand) setExpandedState(true);
    },
    [currentTrack, status, togglePlay, beginTrack, autoExpand]
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex: number, src: string) => {
      const track = tracks[startIndex];
      if (!track) return;
      let finalTracks = tracks;
      let finalIndex = startIndex;
      if (shufflePref && tracks.length > 2) {
        const shuffled = shuffleNewQueue(tracks, startIndex);
        finalTracks = shuffled.tracks;
        finalIndex = shuffled.startIndex;
      }
      beginTrack(finalTracks[finalIndex], finalTracks, finalIndex, src);
      if (autoExpand) setExpandedState(true);
    },
    [beginTrack, shufflePref, autoExpand]
  );

  const stepQueue = useCallback(
    (delta: -1 | 1) => {
      if (queue.length === 0 || queueIndex < 0) return;
      const nextIndex = stepIndex(queue.length, queueIndex, delta);
      const track = queue[nextIndex];
      if (track) beginTrack(track, queue, nextIndex, null);
    },
    [queue, queueIndex, beginTrack]
  );

  const next = useCallback(() => stepQueue(1), [stepQueue]);
  const prev = useCallback(() => stepQueue(-1), [stepQueue]);

  useEffect(() => {
    nextRef.current = next;
    prevRef.current = prev;
  }, [next, prev]);

  const seek = useCallback((seconds: number) => {
    pendingSeekRef.current = null;
    const track = currentTrack;
    if (track && isEmbedPlayable(track) && ytControllerRef.current.isControllable()) {
      ytControllerRef.current.seek(seconds);
      setElapsed(Math.max(0, seconds));
      return;
    }
    const audio = audioRef.current;
    if (!audio || !audio.getAttribute('src') || !Number.isFinite(audio.duration)) return;
    const clamped = Math.min(Math.max(0, seconds), audio.duration);
    audio.currentTime = clamped;
    setElapsed(clamped);
  }, [currentTrack]);

  useEffect(() => {
    seekRef.current = seek;
  }, [seek]);

  const closeEmbed = useCallback(() => {
    ytControllerRef.current.destroy();
    setEmbedControllable(false);
    setEmbedActive(false);
    setIsPlaying(false);
    setStatus('paused');
  }, []);

  const attachEmbedHost = useCallback((el: HTMLElement | null) => {
    setEmbedHost(el);
  }, []);

  // ------------------------------------------------------------------
  // Queue management
  // ------------------------------------------------------------------
  const addToQueue = useCallback(
    (tracks: Track | Track[]): number => {
      const list = Array.isArray(tracks) ? tracks : [tracks];
      if (list.length === 0) return 0;
      if (queue.length === 0 && !currentTrack) {
        // Nothing playing yet: the added batch becomes the playable queue.
        beginTrack(list[0], [...list], 0, 'Queue');
      } else {
        setQueue((prev) => list.reduce<Track[]>((acc, t) => appendTrack(acc, t), prev));
      }
      return list.length;
    },
    [queue, currentTrack, beginTrack]
  );

  const playNextInQueue = useCallback(
    (track: Track) => {
      if (queue.length === 0 || queueIndex < 0) {
        beginTrack(track, [track], 0, 'Queue');
        return;
      }
      setQueue((prev) => insertAfterCurrent(prev, queueIndex, track));
    },
    [queue, queueIndex, beginTrack]
  );

  const removeFromQueue = useCallback(
    (index: number): boolean => {
      if (index < 0 || index >= queue.length) return false;
      if (index === queueIndex) return false; // never remove the playing track
      setQueue((prev) => removeAt(prev, index));
      if (index < queueIndex) setQueueIndex((i) => i - 1);
      return true;
    },
    [queue, queueIndex]
  );

  const clearQueue = useCallback(() => {
    if (currentTrack && queueIndex >= 0) {
      // Keep the current track playable; clear only what comes after it.
      setQueue([currentTrack]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(-1);
    }
  }, [currentTrack, queueIndex]);

  const moveQueueItem = useCallback(
    (from: number, to: number) => {
      const result = moveItemFrom(queue, from, to, queueIndex);
      setQueue(result.queue);
      setQueueIndex(result.currentIndex);
    },
    [queue, queueIndex]
  );

  const shuffleQueueNow = useCallback(() => {
    setQueue(shuffleKeepingCurrent(queue, queueIndex));
  }, [queue, queueIndex]);

  // ------------------------------------------------------------------
  // YouTube embed host lifecycle (single official player instance)
  // ------------------------------------------------------------------
  useEffect(() => {
    const track = currentTrack;
    if (!embedActive || !embedHost || !track || !isEmbedPlayable(track)) {
      return undefined;
    }
    const videoId = getYouTubeId(track);
    if (!videoId) return undefined;

    let cancelled = false;
    let readyTimer: number | undefined;

    const controller = ytControllerRef.current;
    void controller
      .mount(embedHost, videoId, {
        onReady: (dur) => {
          if (cancelled) return;
          setEmbedControllable(controller.isControllable());
          setDuration((d) => (dur > 0 ? dur : d > 0 ? d : track.durationSec ?? 0));
          if (controller.isControllable()) {
            controller.setVolume(volume);
            controller.mute(muted);
            const pending = pendingSeekRef.current;
            if (pending && pending.trackId === track.id) {
              controller.seek(pending.at);
              setElapsed(pending.at);
            }
            pendingSeekRef.current = null;
          }
          // If no state event ever arrives (autoplay blocked), surface an
          // honest paused state instead of a stuck spinner.
          readyTimer = window.setTimeout(() => {
            if (!cancelled && mirrorRef.current.status === 'loading') {
              setStatus('paused');
              setIsPlaying(false);
              setErrorMessage('Press play to start — the browser blocked automatic playback.');
            }
          }, 2500);
        },
        onStateChange: (state) => {
          if (cancelled) return;
          window.clearTimeout(readyTimer);
          if (state === 'playing') {
            setStatus('playing');
            setIsPlaying(true);
            setErrorMessage(null);
          } else if (state === 'paused') {
            setStatus('paused');
            setIsPlaying(false);
          } else if (state === 'buffering') {
            setStatus('loading');
          } else if (state === 'ended') {
            // Natural end: apply repeat / auto-advance like native audio.
            const { queue: q, queueIndex: idx, autoAdvance: adv, repeatMode: rep } =
              mirrorRef.current;
            const ni = endedNextIndex(q.length, idx, rep, adv);
            if (ni === null) {
              setIsPlaying(false);
              setStatus('paused');
            } else {
              const t = q[ni];
              if (t) {
                // Defer: never destroy/recreate the official player from
                // inside its own event callback.
                window.setTimeout(() => {
                  attemptedRef.current.clear();
                  beginTrack(t, q, ni, null, false);
                }, 0);
              }
            }
          } else if (state === 'cued') {
            setStatus('loading');
          }
        },
        onError: (code) => {
          if (cancelled) return;
          handleEmbedFailure(youtubeErrorMessage(code));
        },
      })
      .catch(() => {
        if (!cancelled) {
          handleEmbedFailure('The official YouTube player failed to load.');
        }
      });

    // Progress poll for the official player timeline (500ms cadence).
    const poll = window.setInterval(() => {
      if (cancelled) return;
      const c = ytControllerRef.current;
      if (c.isControllable() && mirrorRef.current.status === 'playing') {
        const t = c.getCurrentTime();
        if (Number.isFinite(t)) setElapsed(t);
        const d = c.getDuration();
        if (d > 0) setDuration(d);
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(readyTimer);
      window.clearInterval(poll);
      controller.destroy();
      setEmbedControllable(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount keyed by host+track+active
  }, [embedActive, embedHost, currentTrack?.id]);

  // ------------------------------------------------------------------
  // Native <audio> element events (incl. error retry + repeat/advance)
  // ------------------------------------------------------------------
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const hasSrc = () => Boolean(audio.getAttribute('src'));

    const onTime = () => {
      if (hasSrc()) setElapsed(audio.currentTime);
    };
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        const pending = pendingSeekRef.current;
        if (pending && pending.at < audio.duration - 1) {
          try {
            audio.currentTime = pending.at;
            setElapsed(pending.at);
          } catch {
            // Seeking unsupported for this resource — start from zero.
          }
        }
        pendingSeekRef.current = null;
      }
    };
    const onPlay = () => {
      if (hasSrc()) {
        setIsPlaying(true);
        setStatus('playing');
      }
    };
    const onPause = () => {
      if (!hasSrc() || audio.ended) return;
      setIsPlaying(false);
      setStatus((prevStatus) => (prevStatus === 'loading' ? prevStatus : 'paused'));
    };
    const onEnded = () => {
      const {
        queue: q,
        queueIndex: idx,
        autoAdvance: shouldAdvance,
        repeatMode: rep,
      } = mirrorRef.current;
      const ni = endedNextIndex(q.length, idx, rep, shouldAdvance);
      if (ni === null) {
        setIsPlaying(false);
        setStatus('paused');
        return;
      }
      const track = q[ni];
      if (!track) return;
      attemptedRef.current.clear(); // natural end = success, reset recovery marks
      if (ni === idx) {
        // Repeat current: restart the same track in place.
        startTrackRef.current(track);
        return;
      }
      setQueueIndex(ni);
      setCurrentTrack(track);
      startTrackRef.current(track);
    };
    const onError = () => {
      if (!hasSrc()) return;
      const trackId = mirrorRef.current.queue[mirrorRef.current.queueIndex]?.id ?? 'unknown';
      // One transparent retry for transient stream failures, then recover.
      if (shouldRetryStream(retriedAudioRef.current, trackId)) {
        retriedAudioRef.current = trackId;
        const src = audio.getAttribute('src');
        if (src) {
          audio.load();
          void audio.play().catch(() => {
            setStatus('error');
            setIsPlaying(false);
            setErrorMessage('The authorized audio source failed to load.');
            skipAfterFailureRef.current('Stream failed after retry');
          });
          return;
        }
      }
      setStatus('error');
      setIsPlaying(false);
      setErrorMessage('The authorized audio source failed to load.');
      skipAfterFailureRef.current('Stream failed');
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, []);

  const volumeRef = useRef(volume);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  const expandedRef = useRef(expanded);
  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);
  useEffect(() => {
    toggleMuteRef.current = toggleMute;
  }, [toggleMute]);

  // ------------------------------------------------------------------
  // Keyboard shortcuts (accessible transport controls)
  // ------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayRef.current();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekRef.current(mirrorRef.current.elapsed + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekRef.current(Math.max(0, mirrorRef.current.elapsed - 5));
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        setVolume(Math.min(1, volumeRef.current + 0.05));
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        setVolume(Math.max(0, volumeRef.current - 0.05));
      } else if (e.code === 'KeyM') {
        toggleMuteRef.current();
      } else if (e.code === 'KeyN') {
        nextRef.current();
      } else if (e.code === 'KeyP') {
        prevRef.current();
      } else if (e.code === 'Escape') {
        // Milestone 7: app modals own Escape while open (the expanded player
        // itself is a dialog surface and must stay minimizable).
        const modalOpen =
          document.querySelector('[role="dialog"][data-app-modal]') !== null;
        if (expandedRef.current && !modalOpen) setExpandedState(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setVolume]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      currentTrack,
      queue,
      queueIndex,
      isPlaying,
      status,
      errorMessage,
      elapsed,
      duration,
      volume,
      muted,
      source,
      embedActive,
      embedControllable,
      autoAdvance,
      repeatMode,
      shufflePref,
      expanded,
      autoExpand,
      playTrack,
      playQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      setAutoAdvance,
      setRepeatMode,
      setShufflePref,
      setExpanded,
      setAutoExpand,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      clearQueue,
      moveQueueItem,
      shuffleQueueNow,
      closeEmbed,
      attachEmbedHost,
    }),
    [
      currentTrack,
      queue,
      queueIndex,
      isPlaying,
      status,
      errorMessage,
      elapsed,
      duration,
      volume,
      muted,
      source,
      embedActive,
      embedControllable,
      autoAdvance,
      repeatMode,
      shufflePref,
      expanded,
      autoExpand,
      playTrack,
      playQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      setAutoAdvance,
      setRepeatMode,
      setShufflePref,
      setExpanded,
      setAutoExpand,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      clearQueue,
      moveQueueItem,
      shuffleQueueNow,
      closeEmbed,
      attachEmbedHost,
    ]
  );

  return (
    <PlayerContext.Provider value={value}>
      <audio ref={audioRef} preload="metadata" aria-hidden="true" />
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer must be used within <PlayerProvider>');
  }
  return ctx;
}

export type { RepeatMode };
