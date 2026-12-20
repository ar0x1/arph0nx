import { useMemo, useState } from 'react';
import { Pause, Play, Video } from 'lucide-react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import { useSectionTracks } from '../hooks/useSectionTracks';
import { MUSIC_EDIT_TYPES, type Track } from '../types/models';
import { isEmbedPlayable, playbackSupport } from '../player/playerContext';
import { SectionHeader } from '../components/ui/SectionHeader';
import { Chip } from '../components/ui/Chip';
import { EmptyState } from '../components/ui/States';
import { EmbedPreview } from '../components/EmbedPreview';
import { useProviderTracks } from '../hooks/useProviderTracks';
import { ProviderSection } from '../components/ProviderSection';

type CategoryKey = 'all' | 'anime' | 'automotive' | 'drift' | 'cinematic' | 'aesthetic';

const CATEGORIES: Array<{ key: CategoryKey; label: string; hint: string }> = [
  { key: 'all', label: 'All Edits', hint: 'Every approved music-centred edit' },
  { key: 'anime', label: 'Anime Edits', hint: 'Anime footage cut to music' },
  { key: 'automotive', label: 'Automotive Edits', hint: 'Car culture set to music' },
  { key: 'drift', label: 'Drift Edits', hint: 'Tyre-smoke drift cuts' },
  { key: 'cinematic', label: 'Cinematic Edits', hint: 'Filmic sequences with music' },
  { key: 'aesthetic', label: 'Aesthetic Music Edits', hint: 'Mood-first aesthetic cuts' },
];

const EDITS_IMG = '/src/assets/images/art_anime_edit_1797757502868.jpg';

function matchesCategory(track: Track, category: CategoryKey): boolean {
  if (category === 'all') return true;
  const tags = track.tags.map((t) => t.toLowerCase());
  const title = track.title.toLowerCase();
  switch (category) {
    case 'anime':
      return track.contentType === 'anime_edit';
    case 'automotive':
      return track.contentType === 'automotive_drift_edit';
    case 'drift':
      return (
        (track.contentType === 'automotive_drift_edit' ||
          track.contentType === 'music_edit') &&
        (tags.some((t) => t.includes('drift')) || title.includes('drift'))
      );
    case 'cinematic':
      return track.contentType === 'cinematic_music_edit';
    case 'aesthetic':
      return (
        (track.contentType === 'music_edit' ||
          track.contentType === 'cinematic_music_edit') &&
        (tags.some((t) => t.includes('aesthetic')) || title.includes('aesthetic'))
      );
    default:
      return true;
  }
}

function EditCard({
  track,
  previewOpen,
  onPreview,
  onPlay,
  isCurrent,
  isPlaying,
}: {
  track: Track;
  previewOpen: boolean;
  onPreview: () => void;
  onPlay: () => void;
  isCurrent: boolean;
  isPlaying: boolean;
}) {
  const support = playbackSupport(track);
  const embed = isEmbedPlayable(track);
  const demo = track.id.startsWith('demo-');

  return (
    <article className="border border-[#262626] bg-[#0C0C0C] hover:bg-[#121212] transition-colors">
      <div className="relative aspect-video overflow-hidden border-b border-[#262626] bg-[#141414]">
        {track.artworkUrl ? (
          <img
            src={track.artworkUrl}
            alt={`${track.title} preview frame`}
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

        <div className="absolute top-2 left-2 flex gap-1.5">
          {demo && (
            <span className="px-1.5 py-0.5 bg-[#F5F5F5] text-[#090909] font-mono text-[9px] font-bold uppercase tracking-widest">
              Demo
            </span>
          )}
          <span className="px-1.5 py-0.5 border border-[#F5F5F5] bg-[#090909]/85 text-[#F5F5F5] font-mono text-[9px] uppercase tracking-widest">
            {track.contentType.replace(/_/g, ' ')}
          </span>
        </div>

        <button
          type="button"
          onClick={onPlay}
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className="absolute inset-0 flex items-center justify-center bg-black/0 hover:bg-black/45 transition-colors cursor-pointer group"
        >
          <span
            className={`w-12 h-12 flex items-center justify-center bg-[#F5F5F5] text-[#090909] transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {embed && (
          <button
            type="button"
            onClick={onPreview}
            aria-label={`Preview ${track.title} with official embed`}
            className="absolute bottom-2 right-2 px-2 py-1 flex items-center gap-1.5 bg-[#090909]/90 border border-[#F5F5F5] text-[#F5F5F5] font-mono text-[9px] uppercase tracking-widest hover:bg-[#F5F5F5] hover:text-[#090909] transition-colors cursor-pointer"
          >
            <Video className="w-3 h-3" aria-hidden="true" />
            {previewOpen ? 'Hide' : 'Preview'}
          </button>
        )}
      </div>

      <div className="p-3">
        <h3 className="text-sm font-semibold text-[#F5F5F5] truncate" title={track.title}>
          {track.title}
        </h3>
        <p className="text-xs text-[#9E9E9E] truncate mt-0.5">{track.artistName}</p>
        <p className="font-mono text-[10px] text-[#737373] uppercase tracking-wider mt-1.5 truncate">
          {support.label} · {track.primaryGenre}
        </p>
      </div>
    </article>
  );
}

export function EditsView() {
  const app = useApp();
  const player = usePlayer();
  const [category, setCategory] = useState<CategoryKey>('all');
  const [previewTrack, setPreviewTrack] = useState<Track | null>(null);

  const { tracks, loading } = useSectionTracks({ contentTypes: MUSIC_EDIT_TYPES, limit: 40 });

  // For narrow categories (drift / aesthetic) fall back to the parent content
  // type when nothing is specifically tagged, with an honest note.
  const { visible, fallbackNote } = useMemo(() => {
    const exact = tracks.filter((t) => matchesCategory(t, category));
    if (exact.length > 0 || category === 'all' || category === 'drift' || category === 'aesthetic') {
      if (exact.length > 0) return { visible: exact, fallbackNote: null };
      const broad =
        category === 'drift'
          ? tracks.filter((t) => t.contentType === 'automotive_drift_edit')
          : category === 'aesthetic'
            ? tracks.filter((t) => t.contentType === 'music_edit')
            : [];
      const note =
        broad.length > 0
          ? `Nothing specifically tagged for “${CATEGORIES.find((c) => c.key === category)?.label}” — showing the parent edit category instead.`
          : null;
      return { visible: broad, fallbackNote: note };
    }
    return { visible: exact, fallbackNote: null };
  }, [tracks, category]);

  const activeCategory = CATEGORIES.find((c) => c.key === category)!;

  // Live YouTube discovery for the visual-edit categories (quota-guarded,
  // cached, official embedded playback only). Other categories skip the
  // provider call entirely to protect the daily API quota.
  const ytPreset: 'anime-edits' | 'automotive-edits' | null =
    category === 'anime'
      ? 'anime-edits'
      : category === 'automotive' || category === 'drift'
        ? 'automotive-edits'
        : null;
  const ytEdits = useProviderTracks({
    provider: 'youtube',
    mode: 'discover',
    preset: ytPreset ?? 'anime-edits',
    limit: 8,
    order: 'date',
    enabled: ytPreset !== null,
  });

  return (
    <div className="space-y-7">
      {/* Header artwork */}
      <div className="relative border border-[#262626] overflow-hidden min-h-[200px] sm:min-h-[240px] flex items-end">
        <img
          src={EDITS_IMG}
          alt="Monochrome grainy anime viaduct frame"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover xerox-contrast"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090909] via-[#090909]/60 to-transparent" />
        <div className="relative p-6 sm:p-8 space-y-2 max-w-2xl">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
            Music-centred visual edits only
          </p>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Music Edits</h2>
          <p className="text-sm text-[#D4D4D4] leading-relaxed">
            Anime edits, automotive and drift cuts, cinematic sequences, and aesthetic music edits.
            Gaming, vlogs, tutorials, news, and podcasts are excluded at the data model level.
          </p>
        </div>
      </div>

      {/* Category filters */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Edit categories">
        {CATEGORIES.map((c) => (
          <Chip
            key={c.key}
            label={c.label}
            active={category === c.key}
            onClick={() => setCategory(c.key)}
            title={c.hint}
          />
        ))}
      </div>

      <SectionHeader
        as="h3"
        title={activeCategory.label}
        subtitle={fallbackNote ?? activeCategory.hint}
        meta={`${visible.length} of ${tracks.length} loaded`}
      />

      {loading && tracks.length === 0 ? (
        <p className="text-xs text-[#737373] font-mono">Loading edits…</p>
      ) : visible.length === 0 ? (
        <EmptyState message={`No approved ${activeCategory.label.toLowerCase()} in the catalogue yet.`} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visible.map((track) => (
            <div key={track.id} className="space-y-3">
              <EditCard
                track={track}
                previewOpen={previewTrack?.id === track.id}
                onPreview={() =>
                  setPreviewTrack((prev) => (prev?.id === track.id ? null : track))
                }
                onPlay={() =>
                  player.playTrack(track, { queue: visible, source: `Edits · ${activeCategory.label}` })
                }
                isCurrent={player.currentTrack?.id === track.id}
                isPlaying={player.isPlaying}
              />
              {previewTrack?.id === track.id && isEmbedPlayable(track) && (
                <EmbedPreview
                  track={track}
                  onClose={() => setPreviewTrack(null)}
                  label="Video preview · official embed"
                />
              )}
            </div>
          ))}
        </div>
      )}

      {ytPreset ? (
        <ProviderSection
          title={`Live ${activeCategory.label} on YouTube`}
          subtitle="YouTube Data API music search — official embedded playback with ads intact; nothing is downloaded or re-hosted."
          provider="youtube"
          state={ytEdits}
          className="space-y-4 pt-2 border-t border-[#1F1F1F]"
        />
      ) : null}

      <p className="text-[11px] text-[#737373] leading-relaxed border-t border-[#1F1F1F] pt-4">
        Previews use each provider's official embed player only. arph0nx never extracts, downloads,
        or re-hosts media from third-party platforms. Entries without an authorized embed show an
        honest playback state instead.
        {app.demoEnabled && ' Demo entries are local preview content.'}
      </p>
    </div>
  );
}
