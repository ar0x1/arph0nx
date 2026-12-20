import { useMemo } from 'react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import { useSectionTracks } from '../hooks/useSectionTracks';
import { phonkFamilySlugs } from '../utils/genreHelpers';
import { MUSIC_EDIT_TYPES, type ContentType, type Genre } from '../types/models';
import { SectionHeader } from '../components/ui/SectionHeader';
import { TrackCard } from '../components/TrackCard';
import { useProviderTracks } from '../hooks/useProviderTracks';
import { ProviderSection } from '../components/ProviderSection';

const DRIFT_IMG = '/src/assets/images/art_drift_phonk_1797757504590.jpg';
const BRAZIL_IMG = '/src/assets/images/art_brazilian_phonk_1797757504148.jpg';
const MEMPHIS_IMG = '/src/assets/images/art_memphis_phonk.jpg';

function prettifySlug(slug: string): string {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** One dynamic subgenre section (own hook instance — hooks stay stable). */
function PhonkSubgenreSection({ slug, genre }: { slug: string; genre?: Genre }) {
  const app = useApp();
  const player = usePlayer();
  const { tracks, loading } = useSectionTracks({ genreSlugs: [slug], limit: 6 });

  const name = genre?.name ?? prettifySlug(slug);
  const description =
    genre?.description ??
    'Dynamic Phonk subgenre loaded from the Firestore taxonomy. Administrators can extend it without code changes.';

  return (
    <section className="space-y-4" id={`phonk-${slug}`}>
      <SectionHeader
        as="h3"
        title={name}
        subtitle={description}
        meta={genre ? `slug · ${genre.slug}` : 'not seeded yet'}
      />
      {loading && tracks.length === 0 ? (
        <p className="text-xs text-[#737373] font-mono">Loading section…</p>
      ) : tracks.length === 0 ? (
        <div className="border border-[#262626] bg-[#0E0E0E] p-6 text-sm text-[#A3A3A3]">
          No approved entries for {name} yet.
          {app.isAdmin && ' Administrators can seed or add tracks from the Admin view.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              currentTrackId={player.currentTrack?.id ?? null}
              isPlaying={player.isPlaying}
              isFavorite={app.favoriteIds.has(track.id)}
              onPlay={(t) => player.playTrack(t, { queue: tracks, source: name })}
              onToggleFavorite={(t) => void app.toggleFavorite(t)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function PhonkView() {
  const app = useApp();
  const player = usePlayer();

  const slugs = useMemo(() => phonkFamilySlugs(app.genres), [app.genres]);
  const genreBySlug = useMemo(() => {
    const map = new Map<string, Genre>();
    for (const g of app.genres) map.set(g.slug, g);
    return map;
  }, [app.genres]);

  // Phonk edits: music-edit content types inside the phonk family.
  const phonkEdits = useSectionTracks({ genreSlugs: slugs, limit: 12 });
  // Live provider feeds: Audius is free/keyless; YouTube is cached + quota-guarded.
  const audiusPhonk = useProviderTracks({
    provider: 'audius',
    mode: 'discover',
    genreSlug: 'phonk',
    limit: 8,
  });
  const ytLatestPhonk = useProviderTracks({
    provider: 'youtube',
    mode: 'discover',
    preset: 'latest-phonk',
    limit: 8,
    order: 'date',
  });

  const editTracks = useMemo(
    () =>
      phonkEdits.tracks.filter((t) =>
        (MUSIC_EDIT_TYPES as ContentType[]).includes(t.contentType)
      ),
    [phonkEdits.tracks]
  );

  return (
    <div className="space-y-10">
      {/* Flagship header */}
      <section className="grid grid-cols-1 md:grid-cols-2 border border-[#262626] bg-[#0D0D0D] overflow-hidden">
        <div className="p-7 sm:p-8 space-y-3 flex flex-col justify-center">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
            Flagship universe · dynamic taxonomy
          </p>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Phonk Universe</h2>
          <p className="text-sm text-[#B3B3B3] leading-relaxed max-w-md">
            Every Phonk family genre is loaded live from Firestore — core slugs plus any subgenre
            an administrator creates (aggressive, atmospheric, classic, and beyond).
          </p>
          <p className="font-mono text-xs text-[#9E9E9E] tabular-nums">
            {slugs.length} subgenre{slugs.length === 1 ? '' : 's'} in taxonomy
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {slugs.map((slug) => (
              <a
                key={slug}
                href={`#phonk-${slug}`}
                className="px-2.5 py-1 border border-[#333333] text-[10px] font-mono uppercase tracking-wider text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] transition-colors"
              >
                {slug}
              </a>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 border-t md:border-t-0 md:border-l border-[#262626]">
          <img
            src={DRIFT_IMG}
            alt="Drift Phonk monochrome illustration"
            referrerPolicy="no-referrer"
            className="w-full h-40 md:h-full object-cover xerox-contrast border-r border-[#262626]"
          />
          <img
            src={BRAZIL_IMG}
            alt="Brazilian Phonk monochrome illustration"
            referrerPolicy="no-referrer"
            className="w-full h-40 md:h-full object-cover xerox-contrast border-r border-[#262626]"
          />
          <img
            src={MEMPHIS_IMG}
            alt="Memphis Phonk cassette illustration"
            referrerPolicy="no-referrer"
            className="w-full h-40 md:h-full object-cover xerox-contrast"
          />
        </div>
      </section>

      {/* Live provider discovery */}
      <ProviderSection
        title="Phonk on Audius"
        subtitle="Live search on Audius — official API, streamed from source with attribution."
        provider="audius"
        state={audiusPhonk}
        className="space-y-4"
      />

      <ProviderSection
        title="Latest Phonk on YouTube"
        subtitle="Newest music-category phonk uploads via the YouTube Data API — playback uses the official embedded player."
        provider="youtube"
        state={ytLatestPhonk}
        className="space-y-4"
      />

      {/* Dynamic subgenre sections */}
      {slugs.map((slug) => (
        <PhonkSubgenreSection key={slug} slug={slug} genre={genreBySlug.get(slug)} />
      ))}

      {/* Phonk Edits */}
      <section className="space-y-4">
        <SectionHeader
          title="Phonk Edits"
          subtitle="Music edits, anime edits, and drift cuts built on Phonk tracks"
          meta={`${editTracks.length} loaded`}
        />
        {editTracks.length === 0 ? (
          <div className="border border-[#262626] bg-[#0E0E0E] p-6 text-sm text-[#A3A3A3]">
            No Phonk edits in the loaded catalogue yet.{' '}
            <button
              type="button"
              onClick={() => app.navigate('edits')}
              className="underline underline-offset-4 text-[#F5F5F5] cursor-pointer"
            >
              Open Music Edits
            </button>{' '}
            for the full edits section.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {editTracks.map((track) => (
              <TrackCard
                key={track.id}
                track={track}
                currentTrackId={player.currentTrack?.id ?? null}
                isPlaying={player.isPlaying}
                isFavorite={app.favoriteIds.has(track.id)}
                onPlay={(t) => player.playTrack(t, { queue: editTracks, source: 'Phonk Edits' })}
                onToggleFavorite={(t) => void app.toggleFavorite(t)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
