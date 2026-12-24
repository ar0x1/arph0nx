import { useState } from 'react';
import { Heart, Pause, Play, Video, ExternalLink, ListPlus, Flag } from 'lucide-react';
import { CONTENT_TYPE_LABELS, type Track } from '../types/models';
import { isDemoTrack } from '../data/demoCatalog';
import { isEmbedPlayable, playbackSupport, usePlayer } from '../player/playerContext';
import { useApp } from '../app/appContext';
import { ReportModal } from './ReportModal';

interface TrackCardProps {
  track: Track;
  currentTrackId: string | null;
  isPlaying: boolean;
  isFavorite: boolean;
  onPlay: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  className?: string;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Editorial artwork card used in grid sections (Featured, Edits, Genre picks).
 */
export function TrackCard({
  track,
  currentTrackId,
  isPlaying,
  isFavorite,
  onPlay,
  onToggleFavorite,
  className = '',
}: TrackCardProps) {
  const player = usePlayer();
  const app = useApp();
  const [reporting, setReporting] = useState(false);

  const active = track.id === currentTrackId;
  const demo = isDemoTrack(track);
  const support = playbackSupport(track);
  const embed = isEmbedPlayable(track);

  return (
    <article
      className={`group relative border border-[#2F2A26] bg-[#111010] hover:bg-[#171615] transition-colors flex flex-col ${className}`}
    >
      <div className="relative aspect-square overflow-hidden bg-[#1A1817] border-b border-[#2F2A26]">
        {track.artworkUrl ? (
          <img
            src={track.artworkUrl}
            alt={`${track.title} artwork`}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <div className="w-full h-full halftone-dots" aria-hidden="true" />
        )}

        {/* Status badges */}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1.5">
          {demo && (
            <span className="px-1.5 py-0.5 bg-[#F4F0E7] text-[#0C0B0A] font-mono text-[9px] font-bold uppercase tracking-widest">
              Demo
            </span>
          )}
          {embed && (
            <span className="px-1.5 py-0.5 border border-[#F4F0E7] bg-[#0C0B0A]/85 text-[#F4F0E7] font-mono text-[9px] uppercase tracking-widest flex items-center gap-1">
              <Video className="w-3 h-3" aria-hidden="true" /> Embed
            </span>
          )}
        </div>

        {/* Play overlay */}
        <button
          type="button"
          onClick={() => onPlay(track)}
          aria-label={active && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/45 transition-colors cursor-pointer"
        >
          <span
            className={`w-12 h-12 flex items-center justify-center bg-[#F4F0E7] text-[#0C0B0A] transition-opacity ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {active && isPlaying ? (
              <Pause className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {!support.playable && (
          <span
            className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-[#0C0B0A]/85 border border-[#423D39] text-[#B6AFA2] font-mono text-[9px] uppercase tracking-widest"
            title={support.detail}
          >
            {support.label}
          </span>
        )}
      </div>

      <div className="p-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#F4F0E7] truncate leading-snug" title={track.title}>
            {track.title}
          </h3>
          <p className="text-xs text-[#A29B8F] truncate mt-0.5" title={track.artistName}>
            {track.artistName}
          </p>
          <p className="font-mono text-[10px] text-[#7A746C] uppercase tracking-wider mt-1.5 truncate">
            {track.primaryGenre} · {formatDuration(track.durationSec)}
          </p>
        </div>
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              const added = player.addToQueue(track);
              app.notify(added > 0 ? 'Added to queue.' : 'Could not add to queue.');
            }}
            aria-label={`Add ${track.title} to queue`}
            title="Add to queue"
            className="p-1.5 text-[#7A746C] hover:text-[#F4F0E7] transition-colors cursor-pointer"
          >
            <ListPlus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(track)}
            aria-label={isFavorite ? `Remove ${track.title} from favorites` : `Save ${track.title} to favorites`}
            className={`p-1.5 shrink-0 transition-colors cursor-pointer ${
              isFavorite ? 'text-[#F4F0E7]' : 'text-[#7A746C] hover:text-[#F4F0E7]'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-[#F4F0E7]' : ''}`} aria-hidden="true" />
          </button>
          {!demo && (
            <button
              type="button"
              onClick={() => setReporting(true)}
              aria-label={`Report ${track.title}`}
              title="Report a problem with this track"
              className="p-1.5 text-[#7A746C] hover:text-[#F4F0E7] transition-colors cursor-pointer"
            >
              <Flag className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {reporting && <ReportModal track={track} onClose={() => setReporting(false)} />}

      {track.playbackMode === 'external_link' && (
        <span className="sr-only">{support.detail}</span>
      )}

      <span className="sr-only">
        {CONTENT_TYPE_LABELS[track.contentType]}
        {demo ? ' — local demo entry, not a real release' : ''}
      </span>
      {track.originalSourceUrl && (
        <a
          href={track.originalSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open original source for ${track.title}`}
          className="absolute bottom-2 right-2 p-1.5 text-[#7A746C] hover:text-[#F4F0E7] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      )}
    </article>
  );
}
