import { useMemo } from 'react';
import { ArrowRight, Flame } from 'lucide-react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import { useSectionTracks } from '../hooks/useSectionTracks';
import { childGenresOf, phonkFamilySlugs, trackInGenre } from '../utils/genreHelpers';
import {
  MUSIC_EDIT_TYPES,
  type ListeningHistoryEntry,
  type Track,
} from '../types/models';
import { getTrackById } from '../services/trackService';
import { SectionHeader } from '../components/ui/SectionHeader';
import { EmptyState, LoadingState } from '../components/ui/States';
import { TrackCard } from '../components/TrackCard';
import { CardSection } from '../components/CardSection';
import { usePersonalizedSections } from '../hooks/usePersonalizedSections';
import { MadeForYouSection } from '../components/reco/MadeForYouSection';
import { BecauseYouListenSection } from '../components/reco/BecauseYouListenSection';
import { FavouriteGenresSection } from '../components/reco/FavouriteGenresSection';
import { SimilarMusicSection } from '../components/reco/SimilarMusicSection';
import { DiscoverArtistsSection } from '../components/reco/DiscoverArtistsSection';
import { ContinueListeningSection } from '../components/reco/ContinueListeningSection';
import { FreshDiscoveriesSection } from '../components/reco/FreshDiscoveriesSection';
import { ExploreGenresSection } from '../components/reco/ExploreGenresSection';
import { useProviderTracks } from '../hooks/useProviderTracks';
import { ProviderSection } from '../components/ProviderSection';

const HERO_IMG = '/src/assets/images/hero_phonk_xerox_1797757503088.jpg';
const DRIFT_IMG = '/src/assets/images/art_drift_phonk_1797757504590.jpg';
const BRAZIL_IMG = '/src/assets/images/art_brazilian_phonk_1797757504148.jpg';

function HistoryRow({ entry, onPlay }: { entry: ListeningHistoryEntry; onPlay: () => void }) {
  return (
    <button
      type="button"
      onClick={onPlay}
      className="w-full text-left flex items-center gap-3 py-3 px-2 border-b border-[#1F1F1F] hover:bg-[#111111] transition-colors cursor-pointer"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[#F5F5F5] truncate">
          {entry.title || entry.trackId}
        </span>
        <span className="block text-xs text-[#9E9E9E] truncate">
          {entry.artistName || 'Unknown'} · {entry.primaryGenre || 'music'}
        </span>
      </span>
      <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373] shrink-0">
        Revisit
      </span>
    </button>
  );
}

export function DiscoverView() {
  const app = useApp();
  const player = usePlayer();

  const phonkSlugs = useMemo(() => phonkFamilySlugs(app.genres), [app.genres]);

  // Milestone 5: rule-based personalised sections (signed-in only).
  const personalized = usePersonalizedSections();
  const recoByKey = useMemo(
    () => new Map(personalized.map((sec) => [sec.key, sec])),
    [personalized]
  );
  const phonkPicks = recoByKey.get('phonkPicks');
  const hasPersonalized = personalized.length > 0;

  const phonk = useSectionTracks({ genreSlugs: phonkSlugs, limit: 8 });
  const english = useSectionTracks({ genreSlugs: ['english-songs'], limit: 6 });
  const hindi = useSectionTracks({ genreSlugs: ['hindi-songs'], limit: 6 });
  const lofi = useSectionTracks({ genreSlugs: ['lo-fi', 'hindi-lo-fi', 'english-lo-fi'], limit: 6 });
  const hiphop = useSectionTracks({ genreSlugs: ['hip-hop', 'rap'], limit: 6 });
  const electronic = useSectionTracks({
    genreSlugs: ['electronic', 'edm', 'house', 'techno'],
    limit: 6,
  });
  const instrumental = useSectionTracks({
    genreSlugs: ['instrumental', 'ambient', 'classical'],
    limit: 6,
  });
  const edits = useSectionTracks({ contentTypes: MUSIC_EDIT_TYPES, limit: 6 });
  // Live provider results (read-only, zero-cost): Audius trending is keyless.
  const audiusTrending = useProviderTracks({ provider: 'audius', mode: 'trending', limit: 8 });

  const featuredSlugs = useMemo(
    () => app.genres.filter((g) => g.isFeatured).map((g) => g.slug),
    [app.genres]
  );

  const featuredTracks = useMemo(() => {
    const fromFeatured = app.tracks.filter((t) =>
      featuredSlugs.some((slug) => trackInGenre(t, slug))
    );
    return (fromFeatured.length > 0 ? fromFeatured : app.tracks).slice(0, 8);
  }, [app.tracks, featuredSlugs]);

  // Personal trending: genres from your own history + favorites; otherwise
  // editorial featured picks (Firestore has no cross-user engagement metrics
  // on the Spark plan, so nothing is fabricated here).
  const topGenres = useMemo(() => {
    const freq = new Map<string, number>();
    for (const e of app.history) {
      if (e.primaryGenre) freq.set(e.primaryGenre, (freq.get(e.primaryGenre) ?? 0) + 2);
    }
    for (const f of app.favorites) {
      if (f.primaryGenre) freq.set(f.primaryGenre, (freq.get(f.primaryGenre) ?? 0) + 1);
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([slug]) => slug);
  }, [app.history, app.favorites]);

  const trendingTracks = useMemo(() => {
    const source =
      topGenres.length > 0
        ? app.tracks.filter((t) => topGenres.some((slug) => trackInGenre(t, slug)))
        : featuredTracks;
    return source.slice(0, 8);
  }, [app.tracks, topGenres, featuredTracks]);

  const trendingSubtitle =
    topGenres.length > 0
      ? `Based on your listening · ${topGenres.join(', ')}`
      : 'Featured genres, newest first — sign in to personalize with your history';

  const latestTracks = useMemo(() => app.tracks.slice(0, 8), [app.tracks]);

  const phonkChildren = useMemo(() => childGenresOf(app.genres, 'phonk'), [app.genres]);

  const handlePlayHistory = async (entry: ListeningHistoryEntry) => {
    const inCatalog = app.tracks.find((t) => t.id === entry.trackId);
    if (inCatalog) {
      player.playTrack(inCatalog, { source: 'Recently played' });
      return;
    }
    try {
      const resolved = await getTrackById(entry.trackId);
      if (resolved) {
        player.playTrack(resolved, { source: 'Recently played' });
      } else {
        app.notify('That track is no longer in the catalogue.');
      }
    } catch {
      app.notify('Could not load that track.');
    }
  };

  const emptyCatalogMsg = app.isAdmin
    ? 'Catalog is empty. Open Settings and run "Seed starter catalog" to populate 23 genres and 7 reference entries.'
    : 'No approved catalog entries have been published yet.';

  return (
    <div className="space-y-12">
      {app.demoEnabled && (
        <div className="border border-[#525252] bg-[#141414] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#E5E5E5] leading-relaxed">
            <span className="font-mono text-[10px] uppercase tracking-widest bg-[#F5F5F5] text-[#090909] px-1.5 py-0.5 mr-2">
              Demo
            </span>
            Local demo catalogue active — clearly labelled preview entries only, never presented as
            real releases. {app.demoPref === 'auto' ? 'Firestore is empty or unreachable.' : 'Forced in Settings.'}
          </p>
          <button
            type="button"
            onClick={() => app.navigate('settings')}
            className="text-[11px] font-semibold underline underline-offset-4 text-[#D4D4D4] hover:text-[#F5F5F5] cursor-pointer whitespace-nowrap"
          >
            Manage in Settings
          </button>
        </div>
      )}

      {/* HERO */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border border-[#262626] bg-[#0D0D0D] items-stretch overflow-hidden">
        <div className="lg:col-span-5 p-7 sm:p-10 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <p className="text-xs text-[#A3A3A3] tracking-wide">
              Independent music archive by ar0x
            </p>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] text-balance">
              A universe of music.
            </h1>
            <p className="text-sm text-[#B8B8B8] leading-relaxed max-w-md">
              Built on Cloud Firestore and Firebase Authentication. Phonk leads the catalog
              alongside lo-fi, Hindi and English releases, electronic music, and music-focused
              edits—excluding non-music clutter.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => app.navigate('phonk')}
              className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] transition-colors whitespace-nowrap cursor-pointer"
            >
              Explore Phonk Universe
            </button>
            <button
              type="button"
              onClick={() => app.navigate('genres')}
              className="px-5 py-2.5 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] transition-colors whitespace-nowrap cursor-pointer"
            >
              Browse Genres
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 relative min-h-[260px] lg:min-h-[380px] bg-[#141414] border-t lg:border-t-0 lg:border-l border-[#262626]">
          <img
            src={HERO_IMG}
            alt="Monochrome high-contrast night expressway and drift coupe"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover xerox-contrast"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090909]/75 via-transparent to-transparent pointer-events-none" />
        </div>
      </section>

      {app.loadingCatalog && app.tracks.length === 0 ? (
        <LoadingState message="Loading Firestore catalogue…" />
      ) : (
        <>
          {/* MILESTONE 5 — personalised discovery (signed-in) */}
          {hasPersonalized && (
            <div className="space-y-12" aria-label="Personalised recommendations">
              <MadeForYouSection section={recoByKey.get('madeForYou')} />
              <BecauseYouListenSection section={recoByKey.get('becauseYouListen')} />
              <FavouriteGenresSection section={recoByKey.get('favouriteGenres')} />
              <SimilarMusicSection section={recoByKey.get('similarMusic')} />
              <DiscoverArtistsSection section={recoByKey.get('discoverArtists')} />
              <ContinueListeningSection section={recoByKey.get('continueListening')} />
              <FreshDiscoveriesSection section={recoByKey.get('freshDiscoveries')} />
              <ExploreGenresSection section={recoByKey.get('exploreGenres')} />
              {phonkPicks && (
                <CardSection
                  title={phonkPicks.title}
                  subtitle={phonkPicks.subtitle}
                  meta={
                    phonkPicks.tracks.length > 0
                      ? `${phonkPicks.tracks.length} picks`
                      : undefined
                  }
                  tracks={phonkPicks.tracks}
                  emptyMessage={phonkPicks.emptyMessage}
                />
              )}
            </div>
          )}

          {/* Guests: honest sign-in prompt — never fake personalisation. */}
          {!app.user && (
            <section className="border border-[#262626] bg-[#0D0D0D] p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Personalised discovery
                </p>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Made for You</h2>
                <p className="text-sm text-[#A3A3A3] leading-relaxed max-w-xl">
                  Sign in to rank Made for You, Because You Listen To… and similar sections from
                  your own favourites and listening history. Rule-based, private to your account —
                  no AI, and browsing stays open without an account.
                </p>
              </div>
              <button
                type="button"
                onClick={app.openAuth}
                className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] transition-colors whitespace-nowrap cursor-pointer self-start sm:self-center"
              >
                Sign in to personalise
              </button>
            </section>
          )}

          {/* Featured / trending / latest are superseded by the personalised
              block for signed-in users — guests keep the full editorial set. */}
          {!hasPersonalized && (
            <CardSection
              title="Featured Music"
              subtitle="Editorially featured genres from the Firestore taxonomy"
              meta={`${featuredTracks.length} entries`}
              tracks={featuredTracks}
              emptyMessage={emptyCatalogMsg}
            />
          )}

          {/* PHONK UNIVERSE TEASER */}
          <section className="border border-[#262626] bg-[#0D0D0D] overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="p-7 sm:p-8 space-y-3 flex flex-col justify-center">
                <div className="flex items-center gap-2 text-[#F5F5F5]">
                  <Flame className="w-5 h-5" aria-hidden="true" />
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                    Flagship universe
                  </span>
                </div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Phonk Universe</h2>
                <p className="text-sm text-[#B3B3B3] leading-relaxed max-w-md">
                  Drift, Brazilian, Memphis, and every dynamic Phonk subgenre the admin taxonomy
                  defines — loaded live from Firestore.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {phonkSlugs.slice(0, 7).map((slug) => (
                    <span
                      key={slug}
                      className="px-2 py-0.5 border border-[#333333] text-[10px] font-mono uppercase tracking-wider text-[#B3B3B3]"
                    >
                      {slug}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => app.navigate('phonk')}
                  className="self-start mt-2 px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] transition-colors cursor-pointer flex items-center gap-2"
                >
                  Enter Phonk Universe <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 border-t md:border-t-0 md:border-l border-[#262626]">
                <img
                  src={DRIFT_IMG}
                  alt="Drift Phonk monochrome tire smoke illustration"
                  referrerPolicy="no-referrer"
                  className="w-full h-44 md:h-full object-cover xerox-contrast border-r border-[#262626]"
                />
                <img
                  src={BRAZIL_IMG}
                  alt="Brazilian Phonk monochrome speaker tower illustration"
                  referrerPolicy="no-referrer"
                  className="w-full h-44 md:h-full object-cover xerox-contrast"
                />
              </div>
            </div>
            {phonk.tracks.length > 0 && (
              <div className="border-t border-[#262626] p-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {phonk.tracks.slice(0, 4).map((track) => (
                    <TrackCard
                      key={track.id}
                      track={track}
                      currentTrackId={player.currentTrack?.id ?? null}
                      isPlaying={player.isPlaying}
                      isFavorite={app.favoriteIds.has(track.id)}
                      onPlay={(t) => player.playTrack(t, { queue: phonk.tracks, source: 'Phonk Universe' })}
                      onToggleFavorite={(t) => void app.toggleFavorite(t)}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>

          {!hasPersonalized && (
            <>
              <CardSection
                title="Trending Music"
                subtitle={trendingSubtitle}
                tracks={trendingTracks}
                emptyMessage="Play or favorite a few tracks and they will shape this section."
                action={
                  <button
                    type="button"
                    onClick={() => app.navigate('search')}
                    className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
                  >
                    Search catalog
                  </button>
                }
              />

              <CardSection
                title="Latest Releases"
                subtitle="Newest approved additions to the catalogue"
                meta={`${latestTracks.length} loaded`}
                tracks={latestTracks}
                emptyMessage={emptyCatalogMsg}
              />
            </>
          )}

          <ProviderSection
            title="Live on Audius"
            subtitle="Trending tracks from the official Audius API — streamed from source with attribution. Not catalogue entries until an admin imports them."
            provider="audius"
            state={audiusTrending}
            className="space-y-4 pt-2"
          />

          <CardSection
            title="English Songs"
            tracks={english.tracks}
            loading={english.loading}
            emptyMessage="No approved English entries yet."
            action={
              <button
                type="button"
                onClick={() => {
                  app.setPendingSearchGenre('english-songs');
                  app.navigate('search');
                }}
                className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
              >
                See all
              </button>
            }
          />

          <CardSection
            title="Hindi Songs"
            tracks={hindi.tracks}
            loading={hindi.loading}
            emptyMessage="No approved Hindi entries yet."
            action={
              <button
                type="button"
                onClick={() => {
                  app.setPendingSearchGenre('hindi-songs');
                  app.navigate('search');
                }}
                className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
              >
                See all
              </button>
            }
          />

          <CardSection
            title="Lo-Fi Collection"
            tracks={lofi.tracks}
            loading={lofi.loading}
            emptyMessage="No approved lo-fi entries yet."
            action={
              <button
                type="button"
                onClick={() => {
                  app.setPendingSearchGenre('lo-fi');
                  app.navigate('search');
                }}
                className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
              >
                See all
              </button>
            }
          />

          <CardSection
            title="Hip-Hop"
            tracks={hiphop.tracks}
            loading={hiphop.loading}
            emptyMessage="No approved hip-hop entries yet."
          />

          <CardSection
            title="Electronic"
            tracks={electronic.tracks}
            loading={electronic.loading}
            emptyMessage="No approved electronic entries yet."
          />

          <CardSection
            title="Instrumental"
            tracks={instrumental.tracks}
            loading={instrumental.loading}
            emptyMessage="No approved instrumental entries yet."
          />

          <CardSection
            title="Music Edits"
            subtitle="Anime, automotive/drift, cinematic, and aesthetic music edits"
            tracks={edits.tracks}
            loading={edits.loading}
            emptyMessage="No music edits published yet."
            action={
              <button
                type="button"
                onClick={() => app.navigate('edits')}
                className="text-xs font-semibold text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
              >
                Open Music Edits
              </button>
            }
          />

          {/* RECENTLY PLAYED */}
          <section className="space-y-4">
            <SectionHeader
              title="Recently Played"
              subtitle={
                app.user
                  ? 'Your listening history from Firestore'
                  : 'Sign in to record and revisit your listening history'
              }
              meta={app.user ? `${app.history.length} entries` : undefined}
            />
            {!app.user ? (
              <EmptyState
                message="Listening history is saved to your account when you play tracks while signed in."
                action={
                  <button
                    type="button"
                    onClick={app.openAuth}
                    className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] cursor-pointer"
                  >
                    Sign in
                  </button>
                }
              />
            ) : app.history.length === 0 ? (
              <EmptyState message="Nothing played yet. Hit play on any track to start your history." />
            ) : (
              <div className="border-t border-[#262626]">
                {app.history.slice(0, 8).map((entry) => (
                  <HistoryRow
                    key={entry.id}
                    entry={entry}
                    onPlay={() => void handlePlayHistory(entry)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Phonk dynamic subgenre index (from Firestore genre documents) */}
      {phonkChildren.length > 0 && (
        <section className="space-y-3 border-t border-[#1F1F1F] pt-8">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Dynamic Phonk subgenres in Firestore
          </p>
          <div className="flex flex-wrap gap-2">
            {phonkChildren.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  app.setPendingSearchGenre(g.slug);
                  app.navigate('search');
                }}
                className="px-3 py-1.5 border border-[#333333] text-xs text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] transition-colors cursor-pointer"
              >
                {g.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
