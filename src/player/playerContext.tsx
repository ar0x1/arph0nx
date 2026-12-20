/**
 * Universal player state for arph0nx.
 *
 * Playback rules (zero-budget / compliance):
 * - native_audio  → played through a single shared <audio> element (authorized URLs only).
 * - embed_video   → official provider embed panel (YouTube nocookie iframe), no scraping.
 * - external_link → honest "open source" state, never a fabricated stream URL.
 * - unavailable   → honest "no authorized stream" state.
 *
 * Playback state lives above the views, so it is preserved while navigating
 * between sections of the app.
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
  source: string | null;
  embedActive: boolean;
  autoAdvance: boolean;
  playTrack: (track: Track, options?: PlayOptions) => void;
  playQueue: (tracks: Track[], startIndex: number, source: string) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  setAutoAdvance: (value: boolean) => void;
  closeEmbed: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

const VOLUME_KEY = 'arph0nx.volume';
const AUTO_ADVANCE_KEY = 'arph0nx.autoAdvance';

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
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
  const [source, setSource] = useState<string | null>(null);
  const [embedActive, setEmbedActive] = useState(false);
  const [autoAdvance, setAutoAdvanceState] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : readStoredBool(AUTO_ADVANCE_KEY, true)
  );

  // Mirror of state for use inside long-lived audio event listeners.
  const mirrorRef = useRef({ queue, queueIndex, autoAdvance });
  useEffect(() => {
    mirrorRef.current = { queue, queueIndex, autoAdvance };
  }, [queue, queueIndex, autoAdvance]);

  const startTrackRef = useRef<(track: Track) => void>(() => undefined);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  const setVolume = useCallback((value: number) => {
    const v = Math.min(1, Math.max(0, value));
    setVolumeState(v);
    try {
      window.localStorage.setItem(VOLUME_KEY, String(v));
    } catch {
      // Storage can be unavailable in private modes — non-blocking.
    }
  }, []);

  const setAutoAdvance = useCallback((value: boolean) => {
    setAutoAdvanceState(value);
    try {
      window.localStorage.setItem(AUTO_ADVANCE_KEY, String(value));
    } catch {
      // Non-blocking.
    }
  }, []);

  const stopCurrent = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setEmbedActive(false);
    setIsPlaying(false);
    setElapsed(0);
  }, []);

  const startTrack = useCallback(
    (track: Track) => {
      const support = playbackSupport(track);
      setErrorMessage(null);
      setElapsed(0);
      setDuration(track.durationSec && track.durationSec > 0 ? track.durationSec : 0);

      if (isNativePlayable(track)) {
        setEmbedActive(false);
        const audio = audioRef.current;
        if (!audio) {
          setStatus('error');
          setErrorMessage('Audio engine unavailable in this browser.');
          return;
        }
        setStatus('loading');
        audio.src = track.playbackReference;
        audio.volume = volume;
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
        setStatus('playing');
        setIsPlaying(true);
        return;
      }

      // Honest unsupported state — never fabricate a stream URL.
      stopCurrent();
      setStatus('unsupported');
      setIsPlaying(false);
      setErrorMessage(support.detail);
    },
    [stopCurrent, volume]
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
      if (embedActive) {
        setEmbedActive(false);
        setIsPlaying(false);
        setStatus('paused');
      } else {
        setEmbedActive(true);
        setIsPlaying(true);
        setStatus('playing');
      }
      return;
    }

    // Unsupported: keep the honest state visible.
    setErrorMessage(playbackSupport(track).detail);
  }, [currentTrack, embedActive]);

  const beginTrack = useCallback(
    (track: Track, nextQueue: Track[], nextIndex: number, src: string | null) => {
      stopCurrent();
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
      beginTrack(track, nextQueue, nextIndex, options.source ?? null);
    },
    [currentTrack, status, togglePlay, beginTrack]
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex: number, src: string) => {
      const track = tracks[startIndex];
      if (!track) return;
      beginTrack(track, tracks, startIndex, src);
    },
    [beginTrack]
  );

  const stepQueue = useCallback(
    (delta: -1 | 1) => {
      if (queue.length === 0 || queueIndex < 0) return;
      const nextIndex = (queueIndex + delta + queue.length) % queue.length;
      const track = queue[nextIndex];
      if (track) beginTrack(track, queue, nextIndex, null);
    },
    [queue, queueIndex, beginTrack]
  );

  const next = useCallback(() => stepQueue(1), [stepQueue]);
  const prev = useCallback(() => stepQueue(-1), [stepQueue]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !audio.getAttribute('src') || !Number.isFinite(audio.duration)) return;
    const clamped = Math.min(Math.max(0, seconds), audio.duration);
    audio.currentTime = clamped;
    setElapsed(clamped);
  }, []);

  const closeEmbed = useCallback(() => {
    setEmbedActive(false);
    setIsPlaying(false);
    setStatus('paused');
  }, []);

  // Native <audio> element events.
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
      const { queue: q, queueIndex: idx, autoAdvance: shouldAdvance } = mirrorRef.current;
      if (!shouldAdvance) {
        setIsPlaying(false);
        setStatus('paused');
        return;
      }
      if (q.length === 0 || idx < 0) return;
      const nextIdx = (idx + 1) % q.length;
      const track = q[nextIdx];
      if (!track) return;
      // Advance without wiping the queue.
      setQueueIndex(nextIdx);
      setCurrentTrack(track);
      startTrackRef.current(track);
    };
    const onError = () => {
      if (!hasSrc()) return;
      setStatus('error');
      setIsPlaying(false);
      setErrorMessage('The authorized audio source failed to load.');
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
      source,
      embedActive,
      autoAdvance,
      playTrack,
      playQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      setAutoAdvance,
      closeEmbed,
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
      source,
      embedActive,
      autoAdvance,
      playTrack,
      playQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      setAutoAdvance,
      closeEmbed,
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
