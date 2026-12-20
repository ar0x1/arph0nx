import { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isDemoTrack } from '../data/demoCatalog';
import {
  isNativePlayable,
  playbackSupport,
  usePlayer,
} from '../player/playerContext';
import { EmbedPreview } from './EmbedPreview';

interface GlobalPlayerBarProps {
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Persistent universal player bar.
 * Handles native audio, official embeds, and honest unsupported states,
 * plus queue inspection, volume, favorites, and loading/error feedback.
 */
export function GlobalPlayerBar({ isFavorite, onToggleFavorite }: GlobalPlayerBarProps) {
  const player = usePlayer();
  const {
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
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    closeEmbed,
    playQueue,
  } = player;

  const [queueOpen, setQueueOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const lastVolumeRef = useRef(volume);
  const queueRef = useRef<HTMLDivElement | null>(null);

  // Close the queue panel on outside click / Escape.
  useEffect(() => {
    if (!queueOpen) return undefined;
    const onClick = (e: MouseEvent) => {
      if (queueRef.current && !queueRef.current.contains(e.target as Node)) {
        setQueueOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQueueOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [queueOpen]);

  const support = currentTrack ? playbackSupport(currentTrack) : null;
  const native = currentTrack ? isNativePlayable(currentTrack) : false;
  const demo = currentTrack ? isDemoTrack(currentTrack) : false;
  const progressPct = duration > 0 ? Math.min((elapsed / duration) * 100, 100) : 0;

  const statusText = (() => {
    if (!currentTrack) return 'Select any entry to start listening';
    if (status === 'loading') return 'Loading authorized stream…';
    if (status === 'error') return errorMessage ?? 'Playback error';
    if (status === 'unsupported') return support?.detail ?? 'Playback unavailable';
    if (demo) return 'Demo audio · locally generated project asset';
    if (source) return `${support?.label ?? 'Playback'} · ${source}`;
    return support?.label ?? 'Ready';
  })();

  const toggleMute = () => {
    if (muted) {
      setVolume(lastVolumeRef.current || 0.8);
      setMuted(false);
    } else {
      lastVolumeRef.current = volume || 0.8;
      setVolume(0);
      setMuted(true);
    }
  };

  return (
    <div className="fixed bottom-0 inset-x-0 z-40" role="region" aria-label="Music player">
      {/* Official embed panel */}
      {embedActive && currentTrack && (
        <div className="px-4 pb-2 flex justify-end pointer-events-none">
          <div className="pointer-events-auto w-full sm:w-96 border border-[#3A3A3A] bg-[#0B0B0B] shadow-2xl">
            <EmbedPreview track={currentTrack} onClose={closeEmbed} label="Now playing · embed" />
          </div>
        </div>
      )}

      {/* Queue panel */}
      {queueOpen && (
        <div
          ref={queueRef}
          className="px-4 pb-2 flex justify-end"
          role="dialog"
          aria-label="Playback queue"
        >
          <div className="w-full sm:w-96 max-h-80 overflow-y-auto border border-[#3A3A3A] bg-[#0B0B0B] shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between px-4 py-2.5 border-b border-[#262626] bg-[#0B0B0B]">
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#9E9E9E]">
                Queue · {queue.length} track{queue.length === 1 ? '' : 's'}
                {source ? ` · ${source}` : ''}
              </p>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="Close queue"
                className="p-1 text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {queue.length === 0 ? (
              <p className="px-4 py-5 text-xs text-[#A3A3A3]">The queue is empty.</p>
            ) : (
              <ul className="divide-y divide-[#1A1A1A]">
                {queue.map((t, idx) => (
                  <li key={`${t.id}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => playQueue(queue, idx, source ?? 'Queue')}
                      className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
                        idx === queueIndex ? 'bg-[#171717]' : 'hover:bg-[#121212]'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-[#737373] tabular-nums w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-[#F5F5F5] truncate">
                          {t.title}
                        </span>
                        <span className="block text-[11px] text-[#9E9E9E] truncate">
                          {t.artistName}
                        </span>
                      </span>
                      {idx === queueIndex && isPlaying && (
                        <span className="font-mono text-[9px] uppercase tracking-widest text-[#F5F5F5] shrink-0">
                          On
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Bar */}
      <div className="h-16 border-t border-[#262626] bg-[#0B0B0B]/97 backdrop-blur-sm">
        {/* Progress line (seekable for native audio) */}
        <div className="relative h-[3px] w-full bg-[#1F1F1F] group">
          <div
            className={`h-full ${native ? 'bg-[#F5F5F5]' : 'bg-[#525252]'}`}
            style={{ width: `${progressPct}%` }}
          />
          {native && (
            <input
              type="range"
              min={0}
              max={Math.max(duration, 1)}
              step={0.5}
              value={elapsed}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Playback position"
              className="absolute left-0 right-0 top-0 w-full h-3 opacity-0 hover:opacity-100 focus:opacity-100 cursor-pointer"
              style={{ accentColor: '#F5F5F5' }}
            />
          )}
        </div>

        <div className="max-w-[1440px] mx-auto h-[61px] px-3 sm:px-6 flex items-center gap-3 sm:gap-4">
          {/* Track metadata */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 shrink-0 border border-[#262626] bg-[#141414] overflow-hidden flex items-center justify-center">
              {currentTrack?.artworkUrl ? (
                <img
                  src={currentTrack.artworkUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover xerox-contrast"
                />
              ) : (
                <Disc3 className="w-4 h-4 text-[#737373]" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#F5F5F5] truncate">
                {currentTrack ? currentTrack.title : 'Global player ready'}
              </p>
              <p
                className="text-[11px] text-[#9E9E9E] truncate flex items-center gap-1.5"
                title={statusText}
              >
                {status === 'loading' && (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                )}
                {currentTrack && (
                  <span className="truncate">{currentTrack.artistName} ·</span>
                )}
                <span className="truncate">{statusText}</span>
                {demo && (
                  <span className="font-mono text-[9px] uppercase tracking-widest border border-[#3A3A3A] px-1 shrink-0">
                    Demo
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Transport */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={prev}
              disabled={queue.length === 0}
              aria-label="Previous track"
              className="p-2 text-[#B3B3B3] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
            >
              <SkipBack className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 flex items-center justify-center bg-[#F5F5F5] text-[#090909] hover:bg-[#DFDFDF] disabled:opacity-30 transition-colors cursor-pointer"
            >
              {status === 'loading' ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={next}
              disabled={queue.length === 0}
              aria-label="Next track"
              className="p-2 text-[#B3B3B3] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Time, volume, queue, favorite */}
          <div className="hidden md:flex items-center justify-end gap-2 flex-1">
            <span className="font-mono text-xs text-[#9E9E9E] tabular-nums mr-1">
              {native && duration > 0
                ? `${formatTime(elapsed)} / ${formatTime(duration)}`
                : '--:-- / --:--'}
            </span>

            <button
              type="button"
              onClick={toggleMute}
              disabled={!native}
              aria-label={muted ? 'Unmute' : 'Mute'}
              title={native ? 'Volume' : 'Volume applies to native audio playback'}
              className="p-2 text-[#9E9E9E] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setVolume(Number(e.target.value));
                setMuted(Number(e.target.value) === 0);
              }}
              disabled={!native}
              aria-label="Volume"
              className="range-mono w-20 disabled:opacity-30"
            />

            <button
              type="button"
              onClick={onToggleFavorite}
              disabled={!currentTrack}
              aria-label={isFavorite ? 'Remove favorite' : 'Favorite track'}
              className="p-2 text-[#9E9E9E] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 ${isFavorite ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => setQueueOpen((o) => !o)}
              aria-expanded={queueOpen}
              aria-label="Toggle playback queue"
              className={`p-2 transition-colors cursor-pointer ${
                queueOpen ? 'text-[#F5F5F5]' : 'text-[#9E9E9E] hover:text-[#F5F5F5]'
              }`}
            >
              <ListMusic className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Compact mobile utilities */}
          <div className="flex md:hidden items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleFavorite}
              disabled={!currentTrack}
              aria-label={isFavorite ? 'Remove favorite' : 'Favorite track'}
              className="p-2 text-[#9E9E9E] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 ${isFavorite ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen((o) => !o)}
              aria-expanded={queueOpen}
              aria-label="Toggle playback queue"
              className={`p-2 cursor-pointer ${queueOpen ? 'text-[#F5F5F5]' : 'text-[#9E9E9E]'}`}
            >
              <ListMusic className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
