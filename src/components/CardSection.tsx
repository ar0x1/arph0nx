import type { ReactNode } from 'react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import type { Track } from '../types/models';
import { SectionHeader } from './ui/SectionHeader';
import { EmptyState } from './ui/States';
import { TrackCard } from './TrackCard';

interface CardSectionProps {
  title: string;
  subtitle?: string;
  meta?: string;
  tracks: Track[];
  loading?: boolean;
  emptyMessage: string;
  action?: ReactNode;
  /** Override the default play behaviour (e.g. resume positions). */
  onPlayTrack?: (track: Track) => void;
}

/**
 * Shared grid of TrackCards used by the Discover page and every
 * recommendation section (single rendering path, no duplication).
 */
export function CardSection({
  title,
  subtitle,
  meta,
  tracks,
  loading,
  emptyMessage,
  action,
  onPlayTrack,
}: CardSectionProps) {
  const app = useApp();
  const player = usePlayer();

  if (loading && tracks.length === 0) {
    return (
      <section className="space-y-4" aria-busy="true">
        <SectionHeader title={title} subtitle={subtitle} />
        <p className="text-xs text-[#737373] font-mono">Loading section…</p>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-label={title}>
      <SectionHeader title={title} subtitle={subtitle} meta={meta} action={action} />
      {tracks.length === 0 ? (
        <EmptyState message={emptyMessage} />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              currentTrackId={player.currentTrack?.id ?? null}
              isPlaying={player.isPlaying}
              isFavorite={app.favoriteIds.has(track.id)}
              onPlay={(t) =>
                onPlayTrack
                  ? onPlayTrack(t)
                  : player.playTrack(t, { queue: tracks, source: title })
              }
              onToggleFavorite={(t) => void app.toggleFavorite(t)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
