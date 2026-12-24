import { Heart, Play, Pause, Plus, Disc3, ListPlus, CornerDownRight } from 'lucide-react';
import { CONTENT_TYPE_LABELS, type Track } from '../types/models';
import { usePlayer } from '../player/playerContext';
import { useApp } from '../app/appContext';

interface TrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: Set<string>;
  onPlay: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onAddToPlaylist?: (track: Track) => void;
  emptyMessage?: string;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function ArtworkThumb({ src, alt }: { src: string; alt: string }) {
  if (!src) {
    return (
      <div className="w-12 h-12 shrink-0 border border-[#2F2A26] bg-[#1A1817] flex items-center justify-center text-[#7A746C]">
        <Disc3 className="w-5 h-5" />
      </div>
    );
  }
  return (
    <div className="w-12 h-12 shrink-0 border border-[#2F2A26] bg-[#1A1817] overflow-hidden">
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover grayscale contrast-125"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
    </div>
  );
}

export function TrackList({
  tracks,
  currentTrackId,
  isPlaying,
  favoriteIds,
  onPlay,
  onToggleFavorite,
  onAddToPlaylist,
  emptyMessage = 'No approved catalog entries found yet.',
}: TrackListProps) {
  const player = usePlayer();
  const app = useApp();

  if (tracks.length === 0) {
    return (
      <div className="border border-[#2F2A26] bg-[#131211] p-10 text-center">
        <p className="text-sm text-[#A7A094]">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="border-t border-[#2F2A26] divide-y divide-[#242221]">
      {tracks.map((track, idx) => {
        const active = track.id === currentTrackId;
        const fav = favoriteIds.has(track.id);
        return (
          <div
            key={track.id}
            className={`group flex items-center gap-4 py-3.5 px-2 transition-colors ${
              active ? 'bg-[#1C1A19]' : 'hover:bg-[#161514]'
            }`}
          >
            <span className="w-7 shrink-0 font-mono text-xs text-[#7A746C] tabular-nums hidden sm:inline">
              {String(idx + 1).padStart(2, '0')}
            </span>

            <button
              type="button"
              onClick={() => onPlay(track)}
              aria-label={active && isPlaying ? `Pause ${track.title}` : `Select ${track.title}`}
              className="w-9 h-9 shrink-0 flex items-center justify-center border border-[#37322F] text-[#F4F0E7] hover:bg-[#F4F0E7] hover:text-[#0C0B0A] transition-colors cursor-pointer"
            >
              {active && isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" />
              )}
            </button>

            <ArtworkThumb src={track.artworkUrl} alt={`${track.title} artwork`} />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onPlay(track)}
                  className="text-sm font-semibold text-[#F4F0E7] truncate hover:underline text-left cursor-pointer"
                >
                  {track.title}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A29B8F] mt-0.5">
                <span className="truncate">{track.artistName}</span>
                <span aria-hidden="true">·</span>
                <span>{track.primaryGenre}</span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">{CONTENT_TYPE_LABELS[track.contentType]}</span>
                <span aria-hidden="true" className="hidden md:inline">·</span>
                <span className="hidden md:inline">{track.language}</span>
              </div>
            </div>

            <span className="hidden lg:inline font-mono text-xs text-[#908981] tabular-nums w-12 text-right">
              {formatDuration(track.durationSec)}
            </span>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  player.playNextInQueue(track);
                  app.notify(`Playing "${track.title}" next.`);
                }}
                aria-label={`Play ${track.title} next`}
                title="Play next"
                className="p-2 text-[#7A746C] hover:text-[#F4F0E7] transition-colors cursor-pointer"
              >
                <CornerDownRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const added = player.addToQueue(track);
                  app.notify(added > 0 ? 'Added to queue.' : 'Could not add to queue.');
                }}
                aria-label={`Add ${track.title} to queue`}
                title="Add to queue"
                className="p-2 text-[#7A746C] hover:text-[#F4F0E7] transition-colors cursor-pointer"
              >
                <ListPlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(track)}
                aria-label={fav ? `Remove ${track.title} from favorites` : `Save ${track.title} to favorites`}
                className={`p-2 transition-colors cursor-pointer ${
                  fav ? 'text-[#F4F0E7]' : 'text-[#7A746C] hover:text-[#F4F0E7]'
                }`}
              >
                <Heart className={`w-4 h-4 ${fav ? 'fill-[#F4F0E7]' : ''}`} />
              </button>

              {onAddToPlaylist && (
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`Add ${track.title} to playlist`}
                  className="p-2 text-[#7A746C] hover:text-[#F4F0E7] transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
