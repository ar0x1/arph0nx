import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  ExternalLink,
  Heart,
  Loader2,
  ListMusic,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { usePlayer, playbackSupport, isNativePlayable } from '../player/playerContext';
import { useApp } from '../app/appContext';
import { isDemoTrack } from '../data/demoCatalog';
import { QueueList } from './QueueList';
import type { RepeatMode } from '../player/queueLogic';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = {
  off: 'queue',
  queue: 'track',
  track: 'off',
};

/**
 * Full-screen expanded listening experience (desktop overlay + mobile
 * full-screen). Monochrome Xerox identity, touch-friendly targets, and the
 * complete transport: timeline, volume, queue, favorite, playlist, and
 * provider attribution.
 */
export function ExpandedPlayer() {
  const player = usePlayer();
  const app = useApp();
  const {
    currentTrack,
    queue,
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
    expanded,
    repeatMode,
    shufflePref,
    setExpanded,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    setRepeatMode,
    setShufflePref,
    shuffleQueueNow,
    closeEmbed,
  } = player;

  const [queueOpen, setQueueOpen] = useState(false);

  // Lock background scroll while the overlay is open.
  useEffect(() => {
    if (!expanded) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [expanded]);

  if (!expanded || !currentTrack) return null;

  const support = playbackSupport(currentTrack);
  const native = isNativePlayable(currentTrack);
  const seekable = native || embedControllable;
  const demo = isDemoTrack(currentTrack);
  const isFav = app.favoriteIds.has(currentTrack.id);
  const progressPct = duration > 0 ? Math.min((elapsed / duration) * 100, 100) : 0;
  const sourceUrl =
    currentTrack.originalSourceUrl ||
    (currentTrack.playbackMode === 'external_link' ? currentTrack.playbackReference : '');

  const statusText = (() => {
    if (status === 'loading') return 'Loading authorized playback…';
    if (status === 'error') return errorMessage ?? 'Playback error';
    if (status === 'unsupported') return support.detail;
    if (demo) return 'Demo audio · locally generated project asset';
    if (isPlaying) return `Playing · ${support.label}`;
    return `${support.label} · paused`;
  })();

  const handleFavorite = () => {
    if (!app.user) {
      app.openAuth();
      app.notify('Sign in to save favorites.');
      return;
    }
    void app.toggleFavorite(currentTrack);
  };

  const handleAddToPlaylist = () => {
    if (!app.user) {
      app.openAuth();
      app.notify('Sign in to build playlists.');
      return;
    }
    app.setAddToPlaylistTrack(currentTrack);
  };

  const repeatLabel =
    repeatMode === 'off' ? 'Repeat off' : repeatMode === 'queue' ? 'Repeat queue' : 'Repeat track';

  return (
    <div
      className="fixed inset-0 z-40 bg-[#0C0B0A] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Full player"
    >

      <div className="relative min-h-full flex flex-col pb-10">
        {/* Header — height must stay 68px: the official embed stage docks here. */}
        <header className="h-[68px] shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 border-b border-[#2F2A26] bg-[#0C0B0A]/95 sticky top-0 z-10">
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Minimize player"
            className="flex items-center gap-1.5 px-2 py-2 text-xs font-semibold text-[#A7A094] hover:text-[#F4F0E7] transition-colors cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" aria-hidden="true" /> Minimize
          </button>
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#A29B8F]">
            Now playing
          </p>
          <button
            type="button"
            onClick={() => setQueueOpen((o) => !o)}
            aria-expanded={queueOpen}
            aria-label="Toggle queue"
            className={`flex items-center gap-1.5 px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              queueOpen ? 'text-[#F4F0E7]' : 'text-[#A7A094] hover:text-[#F4F0E7]'
            }`}
          >
            <ListMusic className="w-4 h-4" aria-hidden="true" /> Queue
            <span className="font-mono tabular-nums text-[10px] text-[#7A746C]">
              {queue.length}
            </span>
          </button>
        </header>

        {/* Hero: official embed stage docks over this spacer when active. */}
        {embedActive ? (
          <div
            className="w-[min(94vw,880px)] mx-auto mt-4 aspect-video border border-[#2F2A26] bg-[#100F0E]"
            aria-hidden="true"
          />
        ) : (
          <div className="flex justify-center pt-8 pb-2 px-4">
            <div className="w-56 h-56 sm:w-72 sm:h-72 border border-[#37322F] bg-[#1A1817] overflow-hidden flex items-center justify-center shrink-0">
              {currentTrack.artworkUrl ? (
                <img
                  src={currentTrack.artworkUrl}
                  alt={`${currentTrack.title} artwork`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <Disc3 className="w-12 h-12 text-[#5B554F]" aria-hidden="true" />
              )}
            </div>
          </div>
        )}

        {/* Metadata */}
        <div className="px-4 sm:px-6 pt-5 pb-1 text-center max-w-2xl mx-auto w-full">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F0E7] truncate">
            {currentTrack.title}
          </h2>
          <p className="text-sm sm:text-base text-[#A7A094] mt-1 truncate">
            {currentTrack.artistName}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-3">
            <span className="font-mono text-[9px] uppercase tracking-widest border border-[#423D39] px-1.5 py-0.5 text-[#B6AFA2]">
              {support.label}
            </span>
            <span className="font-mono text-[9px] uppercase tracking-widest border border-[#423D39] px-1.5 py-0.5 text-[#B6AFA2]">
              {currentTrack.sourceProvider}
            </span>
            <span className="font-mono text-[9px] uppercase tracking-widest border border-[#423D39] px-1.5 py-0.5 text-[#B6AFA2]">
              {currentTrack.primaryGenre}
            </span>
            {demo && (
              <span className="font-mono text-[9px] uppercase tracking-widest bg-[#F4F0E7] text-[#0C0B0A] px-1.5 py-0.5 font-bold">
                Demo
              </span>
            )}
          </div>
          <p
            className="text-xs text-[#908981] mt-3 flex items-center justify-center gap-1.5"
            title={statusText}
          >
            {status === 'loading' && (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{statusText}</span>
          </p>
        </div>

        {/* Timeline */}
        <div className="px-4 sm:px-8 pt-4 max-w-2xl mx-auto w-full">
          <div className="relative h-[3px] w-full bg-[#242221] group">
            <div
              className={`h-full ${seekable ? 'bg-[#E8C49A]' : 'bg-[#5B554F]'}`}
              style={{ width: `${progressPct}%` }}
            />
            {seekable && duration > 0 && (
              <input
                type="range"
                min={0}
                max={duration}
                step={0.5}
                value={Math.min(elapsed, duration)}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Playback position"
                className="absolute left-0 right-0 top-0 w-full h-3 opacity-0 hover:opacity-100 focus:opacity-100 cursor-pointer"
                style={{ accentColor: '#E8C49A' }}
              />
            )}
          </div>
          <div className="flex items-center justify-between mt-1.5 font-mono text-[11px] text-[#A29B8F] tabular-nums">
            <span>{seekable ? formatTime(elapsed) : '--:--'}</span>
            {!seekable && (
              <span className="text-[10px] text-[#7A746C]">
                Timeline follows the official player
              </span>
            )}
            <span>{seekable && duration > 0 ? formatTime(duration) : '--:--'}</span>
          </div>
        </div>

        {/* Transport */}
        <div className="flex items-center justify-center gap-3 sm:gap-5 pt-5 px-4">
          <button
            type="button"
            onClick={() => {
              const nextMode = !shufflePref;
              setShufflePref(nextMode);
              if (nextMode) shuffleQueueNow();
            }}
            aria-label={shufflePref ? 'Shuffle on' : 'Shuffle off'}
            aria-pressed={shufflePref}
            className={`p-3 transition-colors cursor-pointer ${
              shufflePref ? 'text-[#F4F0E7]' : 'text-[#7A746C] hover:text-[#F4F0E7]'
            }`}
          >
            <Shuffle className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={prev}
            disabled={queue.length === 0}
            aria-label="Previous track"
            className="p-3 text-[#B6AFA2] hover:text-[#F4F0E7] disabled:opacity-30 transition-colors cursor-pointer"
          >
            <SkipBack className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-14 h-14 flex items-center justify-center bg-[#F4F0E7] text-[#0C0B0A] hover:bg-[#ECE6DB] disabled:opacity-30 transition-colors cursor-pointer"
          >
            {status === 'loading' ? (
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause className="w-6 h-6" aria-hidden="true" />
            ) : (
              <Play className="w-6 h-6 ml-0.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={next}
            disabled={queue.length === 0}
            aria-label="Next track"
            className="p-3 text-[#B6AFA2] hover:text-[#F4F0E7] disabled:opacity-30 transition-colors cursor-pointer"
          >
            <SkipForward className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRepeatMode(NEXT_REPEAT[repeatMode])}
            aria-label={repeatLabel}
            aria-pressed={repeatMode !== 'off'}
            title={repeatLabel}
            className={`p-3 transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-[#F4F0E7]' : 'text-[#7A746C] hover:text-[#F4F0E7]'
            }`}
          >
            {repeatMode === 'track' ? (
              <Repeat1 className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Repeat className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Volume + actions */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 pt-5 px-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              disabled={!native && !embedControllable}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-2.5 text-[#A29B8F] hover:text-[#F4F0E7] disabled:opacity-30 transition-colors cursor-pointer"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Volume2 className="w-5 h-5" aria-hidden="true" />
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
                if (muted && Number(e.target.value) > 0) toggleMute();
              }}
              disabled={!native && !embedControllable}
              aria-label="Volume"
              className="range-mono w-28 sm:w-36 disabled:opacity-30"
            />
          </div>

          <span aria-hidden="true" className="text-[#423D39] hidden sm:inline">
            |
          </span>

          <button
            type="button"
            onClick={handleFavorite}
            aria-label={isFav ? 'Remove favorite' : 'Favorite track'}
            aria-pressed={isFav}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border transition-colors cursor-pointer ${
              isFav
                ? 'border-[#F4F0E7] text-[#F4F0E7]'
                : 'border-[#423D39] text-[#A7A094] hover:border-[#F4F0E7] hover:text-[#F4F0E7]'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-[#F4F0E7]' : ''}`} aria-hidden="true" />
            {isFav ? 'Saved' : 'Favorite'}
          </button>

          <button
            type="button"
            onClick={handleAddToPlaylist}
            aria-label="Add to playlist"
            className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border border-[#423D39] text-[#A7A094] hover:border-[#F4F0E7] hover:text-[#F4F0E7] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Playlist
          </button>

          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border border-[#423D39] text-[#A7A094] hover:border-[#F4F0E7] hover:text-[#F4F0E7] transition-colors"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" /> Source
            </a>
          )}
        </div>

        {/* Attribution */}
        <p className="text-center text-[11px] text-[#7A746C] pt-4 px-4 leading-relaxed max-w-xl mx-auto">
          {source ? `Playback source · ${source}` : 'Playback'} — {support.detail}
          {embedActive && ' Playback stays on the official YouTube player.'}
          {currentTrack.attribution ? ` · ${currentTrack.attribution}` : ''}
        </p>

        {/* Queue */}
        {queueOpen && (
          <div className="px-4 sm:px-6 pt-6 max-w-2xl mx-auto w-full">
            <div className="border border-[#2F2A26] bg-[#100F0E] max-h-[40vh] overflow-y-auto">
              <QueueList />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
