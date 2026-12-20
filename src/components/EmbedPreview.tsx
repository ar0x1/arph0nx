import { X } from 'lucide-react';
import { getYouTubeId } from '../player/playerContext';
import type { Track } from '../types/models';

interface EmbedPreviewProps {
  track: Track;
  onClose?: () => void;
  /** Panel label shown above the iframe. */
  label?: string;
}

/**
 * Official provider embed (YouTube nocookie iframe).
 * No scraping, no extracted media, no third-party downloads — only the
 * provider's own embeddable player, per API_ARCHITECTURE.md compliance rules.
 */
export function EmbedPreview({ track, onClose, label }: EmbedPreviewProps) {
  const videoId = getYouTubeId(track);

  if (!videoId) {
    return (
      <div className="border border-[#3A3A3A] bg-[#141414] p-4 text-xs text-[#B3B3B3]">
        No official embed is available for this entry.
      </div>
    );
  }

  return (
    <div className="border border-[#3A3A3A] bg-[#0B0B0B]">
      <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-[#262626]">
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#9E9E9E] truncate">
          {label ?? 'Official embed'} · {track.artistName}
        </p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close embed preview"
            className="p-1 text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="relative aspect-video bg-black">
        <iframe
          key={videoId}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&autoplay=1`}
          title={`${track.title} — official embed player`}
          className="absolute inset-0 w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    </div>
  );
}
