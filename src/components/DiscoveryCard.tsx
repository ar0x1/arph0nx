/**
 * DiscoveryCard — unified result card for provider discovery results.
 * Shows source provider, artwork, artist, title, genre, language, date,
 * availability, honest content-review flags, and duplicate warnings.
 * Admins get the "import to pending catalogue" action.
 */

import { ExternalLink, Play } from 'lucide-react';
import { usePlayer } from '../player/playerContext';
import type { DiscoveryItem } from '../services/musicDiscoveryService';

interface DiscoveryCardProps {
  item: DiscoveryItem;
  queue: DiscoveryItem[];
  sourceLabel: string;
  showImport?: boolean;
  onImport?: (item: DiscoveryItem) => void;
  importing?: boolean;
}

const PROVIDER_BADGE = {
  Audius: 'bg-[#1B6BE5] text-white border-[#1B6BE5]',
  YouTube: 'bg-[#FF0033] text-white border-[#FF0033]',
} as const;

const AVAILABILITY_LABEL: Record<DiscoveryItem['availability'], string> = {
  streamable: 'Source audio',
  embed: 'Official embed',
  external: 'Open source',
  unavailable: 'Unavailable',
};

function formatDate(iso?: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function DiscoveryCard({
  item,
  queue,
  sourceLabel,
  showImport = false,
  onImport,
  importing = false,
}: DiscoveryCardProps) {
  const player = usePlayer();
  const { track, candidate } = item;
  const playable =
    track.playbackMode === 'native_audio' || track.playbackMode === 'embed_video';

  return (
    <article className="group relative border border-[#262626] bg-[#0C0C0C] hover:bg-[#121212] transition-colors flex flex-col">
      <div className="relative aspect-square overflow-hidden bg-[#141414] border-b border-[#262626]">
        {track.artworkUrl ? (
          <img
            src={track.artworkUrl}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover xerox-contrast"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <div className="w-full h-full halftone-dots" aria-hidden="true" />
        )}

        <div className="absolute top-2 left-2 flex flex-wrap gap-1.5 max-w-[calc(100%-1rem)]">
          <span
            className={`px-1.5 py-0.5 border font-mono text-[9px] font-bold uppercase tracking-widest ${PROVIDER_BADGE[item.providerLabel]}`}
          >
            {item.providerLabel}
          </span>
          {item.contentVerdict === 'uncertain' ? (
            <span className="px-1.5 py-0.5 bg-[#F5B83D] text-[#090909] border border-[#F5B83D] font-mono text-[9px] font-bold uppercase tracking-widest">
              Needs review
            </span>
          ) : null}
          {item.catalogueMatches.length > 0 ? (
            <span className="px-1.5 py-0.5 bg-[#F5F5F5] text-[#090909] border border-[#F5F5F5] font-mono text-[9px] font-bold uppercase tracking-widest">
              Possible duplicate
            </span>
          ) : null}
          {item.crossProviderDuplicate ? (
            <span className="px-1.5 py-0.5 bg-[#090909]/85 text-[#F5F5F5] border border-[#F5F5F5] font-mono text-[9px] font-bold uppercase tracking-widest">
              Same title elsewhere
            </span>
          ) : null}
        </div>

        {playable ? (
          <button
            type="button"
            onClick={() =>
              player.playTrack(track, {
                queue: queue.map((i) => i.track),
                source: `${sourceLabel} · ${item.providerLabel}`,
              })
            }
            className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/45 transition-colors cursor-pointer"
            aria-label={`Play ${track.title}`}
          >
            <span className="w-12 h-12 flex items-center justify-center bg-[#F5F5F5] text-[#090909] opacity-0 group-hover:opacity-100 transition-opacity">
              <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
            </span>
          </button>
        ) : null}

        <a
          href={track.originalSourceUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="absolute bottom-2 right-2 p-1.5 bg-[#090909]/85 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          aria-label={`Open original ${item.providerLabel} source (new tab)`}
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

      <div className="p-3 flex flex-col gap-1.5 flex-1">
        <h3
          className="text-sm font-semibold text-[#F5F5F5] leading-snug line-clamp-2"
          title={track.title}
        >
          {track.title}
        </h3>
        <p className="text-xs text-[#9E9E9E] truncate" title={track.artistName}>
          {track.artistName}
        </p>

        <div className="flex flex-wrap gap-1">
          {track.genres.slice(0, 2).map((g) => (
            <span
              key={g}
              className="px-1.5 py-0.5 border border-[#2E2E2E] text-[9px] font-mono uppercase tracking-wider text-[#B3B3B3]"
            >
              {g}
            </span>
          ))}
          <span className="px-1.5 py-0.5 border border-[#2E2E2E] text-[9px] font-mono uppercase tracking-wider text-[#B3B3B3]">
            {track.language}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="font-mono text-[10px] text-[#737373] uppercase tracking-wider truncate">
            {[AVAILABILITY_LABEL[item.availability], formatDate(candidate.publishedAt)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>

        {showImport && onImport ? (
          <button
            type="button"
            onClick={() => onImport(item)}
            disabled={importing}
            className="mt-1 w-full px-3 py-2 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest border border-[#F5F5F5] hover:bg-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Review & import to catalogue
          </button>
        ) : (
          <span className="mt-1 font-mono text-[9px] text-[#737373] uppercase tracking-widest">
            External result · not in catalogue
          </span>
        )}
      </div>
    </article>
  );
}
