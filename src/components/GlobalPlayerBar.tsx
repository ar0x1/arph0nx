import { useEffect, useState } from 'react';
import { Disc3, Heart, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { Track } from '../types/models';

interface GlobalPlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isFavorite: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function GlobalPlayerBar({
  currentTrack,
  isPlaying,
  isFavorite,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleFavorite,
}: GlobalPlayerBarProps) {
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);

  const duration = currentTrack?.durationSec && currentTrack.durationSec > 0 ? currentTrack.durationSec : 180;

  useEffect(() => {
    setElapsed(0);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const timer = window.setInterval(() => {
      setElapsed((prev) => (prev + 1 >= duration ? 0 : prev + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, currentTrack, duration]);

  const pct = currentTrack ? Math.min((elapsed / duration) * 100, 100) : 0;

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-40 h-16 border-t border-[#262626] bg-[#0B0B0B]/95 backdrop-blur-sm"
      role="region"
      aria-label="Global player placeholder"
    >
      <div className="h-[2px] w-full bg-[#1F1F1F]">
        <div
          className="h-full bg-[#F5F5F5] transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="max-w-[1440px] mx-auto h-[62px] px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Track metadata */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 shrink-0 border border-[#262626] bg-[#141414] overflow-hidden flex items-center justify-center">
            {currentTrack?.artworkUrl ? (
              <img
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover grayscale contrast-125"
              />
            ) : (
              <Disc3 className="w-4 h-4 text-[#737373]" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-[#F5F5F5] truncate">
              {currentTrack ? currentTrack.title : 'Global player ready'}
            </p>
            <p className="text-[11px] text-[#9E9E9E] truncate">
              {currentTrack
                ? `${currentTrack.artistName} · ${currentTrack.sourceProvider} · player placeholder`
                : 'Select any catalog entry to inspect provider playback slot'}
            </p>
          </div>
        </div>

        {/* Transport controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            disabled={!currentTrack}
            aria-label="Previous track"
            className="p-2 text-[#B3B3B3] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-9 h-9 flex items-center justify-center bg-[#F5F5F5] text-[#090909] hover:bg-[#DFDFDF] disabled:opacity-30 transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!currentTrack}
            aria-label="Next track"
            className="p-2 text-[#B3B3B3] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Time & utility */}
        <div className="hidden md:flex items-center justify-end gap-3 flex-1">
          <span className="font-mono text-xs text-[#9E9E9E] tabular-nums">
            {currentTrack ? `${formatTime(elapsed)} / ${formatTime(duration)}` : '0:00 / 0:00'}
          </span>
          <button
            type="button"
            onClick={onToggleFavorite}
            disabled={!currentTrack}
            aria-label={isFavorite ? 'Remove favorite' : 'Favorite track'}
            className="p-2 text-[#9E9E9E] hover:text-[#F5F5F5] disabled:opacity-30 cursor-pointer"
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="p-2 text-[#9E9E9E] hover:text-[#F5F5F5] cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
