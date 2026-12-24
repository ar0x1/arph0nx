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
      <div className="border border-[#423D39] bg-[#1A1817] p-4 text-xs text-[#B6AFA2]">
        No official embed is available for this entry.
      </div>
    );
  }

  return (
    <div className="border border-[#423D39] bg-[#100F0E]">
      <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-[#2F2A26]">
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#A29B8F] truncate">
          {label ?? 'Official embed'} · {track.artistName}
        </p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close embed preview"
            className="p-1 text-[#A7A094] hover:text-[#F4F0E7] cursor-pointer"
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
