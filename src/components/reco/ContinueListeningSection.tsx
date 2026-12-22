import { usePlayer } from '../../player/playerContext';
import type { RecoSection } from '../../services/recommendationService';
import { CardSection } from '../CardSection';

interface Props {
  section?: RecoSection | null;
}

/**
 * Continue Listening — previously played tracks with resume support: when a
 * history entry recorded meaningful progress, playback starts from that
 * point (native audio and controllable YouTube embeds).
 */
export function ContinueListeningSection({ section }: Props) {
  const player = usePlayer();
  if (!section) return null;

  return (
    <CardSection
      title={section.title}
      subtitle={section.subtitle}
      meta={section.tracks.length > 0 ? `${section.tracks.length} recent` : undefined}
      tracks={section.tracks}
      emptyMessage={section.emptyMessage}
      onPlayTrack={(track) => {
        const resumeAt = section.resumeById?.get(track.id) ?? undefined;
        player.playTrack(track, {
          queue: section.tracks,
          source: 'Continue Listening',
          ...(resumeAt ? { resumeAt } : {}),
        });
      }}
    />
  );
}
