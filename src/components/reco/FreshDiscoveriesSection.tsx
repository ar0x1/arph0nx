import type { RecoSection } from '../../services/recommendationService';
import { CardSection } from '../CardSection';

interface Props {
  section?: RecoSection | null;
}

/**
 * Fresh Discoveries — newest approved catalogue entries.
 * Renders nothing when the recommendation builder omitted the section
 * (empty / not applicable) so the homepage never fills with dead rows.
 */
export function FreshDiscoveriesSection({ section }: Props) {
  if (!section) return null;
  return (
    <CardSection
      title={section.title}
      subtitle={section.subtitle}
      meta={section.tracks.length > 0 ? `${section.tracks.length} picks` : undefined}
      tracks={section.tracks}
      emptyMessage={section.emptyMessage}
    />
  );
}
