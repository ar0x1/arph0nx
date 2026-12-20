/**
 * DiscoveryView — the dedicated discovery interface (Milestone 3).
 *
 * Section A: the multi-provider Discovery control panel.
 * Section B: nine dynamic collections that clearly distinguish live provider
 * results from approved Firestore catalogue entries. Trending rows only claim
 * what providers actually support — no invented play counts or rankings.
 *
 * Provider rows auto-load (user-triggered page view, 10-min service cache,
 * YouTube quota guarded by the daily self-cap).
 */

import { useMemo } from 'react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import { useDiscovery } from '../hooks/useDiscovery';
import { DiscoveryPanel } from '../components/DiscoveryPanel';
import { DiscoveryCard } from '../components/DiscoveryCard';
import { SectionHeader } from '../components/ui/SectionHeader';
import { EmptyState, LoadingState } from '../components/ui/States';
import { TrackCard } from '../components/TrackCard';
import { ContentType, type Genre, type Track } from '../types/models';
import type { UseDiscoveryState } from '../hooks/useDiscovery';

function ProviderCollection({
  title,
  subtitle,
  sourceLabel,
  state,
}: {
  title: string;
  subtitle: string;
  sourceLabel: string;
  state: UseDiscoveryState;
}) {
  const failed = state.outcomes.length > 0 && state.outcomes.every((o) => !o.ok);
  return (
    <section className="space-y-4" aria-label={title}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        meta={
          <span className="px-1.5 py-0.5 border border-[#333333] uppercase">
            {sourceLabel}
          </span>
        }
      />
      {state.loading && state.items.length === 0 ? (
        <LoadingState message={`Loading ${title}…`} className="border-[#262626]" />
      ) : state.error || (failed && state.items.length === 0) ? (
        <EmptyState
          message={
            state.error ??
            state.warnings[0] ??
            'Provider unavailable for this collection — try the Discovery panel to retry.'
          }
          className="border-[#262626]"
        />
      ) : state.items.length === 0 ? (
        <EmptyState
          message="No results right now — provider metadata for this collection is empty. Nothing is fabricated."
          className="border-[#262626]"
        />
      ) : (
        <>
          <div className="grid gap-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {state.items.map((item) => (
              <DiscoveryCard
                key={item.track.id}
                item={item}
                queue={state.items}
                sourceLabel={title}
              />
            ))}
          </div>
          {state.warnings.length > 0 ? (
            <p className="text-[11px] text-[#F0C28F] leading-relaxed">
              ⚠ {state.warnings.join(' · ')}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

function CatalogueCollection({
  title,
  subtitle,
  tracks,
  emptyMessage,
}: {
  title: string;
  subtitle: string;
  tracks: Track[];
  emptyMessage: string;
}) {
  const app = useApp();
  const player = usePlayer();
  return (
    <section className="space-y-4" aria-label={title}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        meta={<span className="px-1.5 py-0.5 border border-[#333333] uppercase">Catalogue</span>}
      />
      {tracks.length === 0 ? (
        <EmptyState message={emptyMessage} className="border-[#262626]" />
      ) : (
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          {tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              currentTrackId={player.currentTrack?.id ?? null}
              isPlaying={player.isPlaying}
              isFavorite={app.favoriteIds.has(track.id)}
              onPlay={(t) => player.playTrack(t, { queue: tracks, source: title })}
              onToggleFavorite={(t) => void app.toggleFavorite(t)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function DiscoveryView() {
  const app = useApp();

  // ── Live provider collections (all normalized via MusicDiscoveryService)
  const latestDiscoveries = useDiscovery({ mode: 'latest', limitPerProvider: 8 });
  const latestPhonk = useDiscovery({ mode: 'latest', genreSlug: 'phonk', limitPerProvider: 6 });
  const trendingPhonk = useDiscovery({
    mode: 'trending',
    genreSlug: 'phonk',
    providers: ['audius'],
    limitPerProvider: 6,
  });
  const latestHindi = useDiscovery({ mode: 'latest', language: 'Hindi', limitPerProvider: 6 });
  const latestEnglish = useDiscovery({ mode: 'latest', language: 'English', limitPerProvider: 6 });
  const lofiCollection = useDiscovery({
    mode: 'search',
    genreSlug: 'lo-fi',
    providers: ['audius'],
    limitPerProvider: 6,
  });
  const trendingEdits = useDiscovery({
    mode: 'trending',
    text: 'music edit',
    contentType: ContentType.MUSIC_EDIT,
    limitPerProvider: 6,
  });

  // ── Firestore catalogue collections
  const recentTracks = useMemo(() => app.tracks.slice(0, 8), [app.tracks]);

  const featuredTracks = useMemo(() => {
    const featuredSlugs = new Set(
      app.genres.filter((g: Genre) => g.isFeatured).map((g) => g.slug)
    );
    if (featuredSlugs.size === 0) return app.tracks.slice(0, 8);
    const matched = app.tracks.filter(
      (t) => featuredSlugs.has(t.primaryGenre) || t.genres.some((g) => featuredSlugs.has(g))
    );
    return (matched.length > 0 ? matched : app.tracks).slice(0, 8);
  }, [app.tracks, app.genres]);

  return (
    <div className="space-y-12">
      {/* ── Control panel ─────────────────────────────────────────── */}
      <DiscoveryPanel
        title="Music discovery engine"
        subtitle="One interface across Audius and YouTube: title/artist search, genre, language, content type, latest/trending modes, date range, bounded pagination. Every result keeps its provider identity; disconnected providers show honest errors instead of fake results."
      />

      {/* ── Dynamic collections ───────────────────────────────────── */}
      <div className="border-t border-[#1F1F1F] pt-10 space-y-12">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-[#F5F5F5]">
            Dynamic collections
          </h2>
          <p className="text-xs text-[#9E9E9E] mt-1 max-w-3xl">
            Live provider rows (badged <span className="font-mono">Audius</span> /{' '}
            <span className="font-mono">YouTube</span>) are external search results — not catalogue
            entries. Rows badged <span className="font-mono">Catalogue</span> are approved Firestore
            entries. Trending claims only what the provider actually reports.
          </p>
        </div>

        <ProviderCollection
          title="Latest Discoveries"
          subtitle="Newest publication dates across connected providers"
          sourceLabel="Live providers"
          state={latestDiscoveries}
        />

        <ProviderCollection
          title="Latest Phonk"
          subtitle="Fresh Phonk uploads from provider metadata, newest first"
          sourceLabel="Live providers"
          state={latestPhonk}
        />

        <ProviderCollection
          title="Trending Phonk"
          subtitle="Audius trending order — real provider popularity, never invented"
          sourceLabel="Audius"
          state={trendingPhonk}
        />

        <CatalogueCollection
          title="Recently Added"
          subtitle="Newest approved additions to the Firestore catalogue"
          tracks={recentTracks}
          emptyMessage="No approved catalogue entries yet."
        />

        <ProviderCollection
          title="Latest Hindi Music"
          subtitle="Hindi-language releases from provider metadata"
          sourceLabel="Live providers"
          state={latestHindi}
        />

        <ProviderCollection
          title="Latest English Music"
          subtitle="English-language releases from provider metadata"
          sourceLabel="Live providers"
          state={latestEnglish}
        />

        <ProviderCollection
          title="Lo-Fi Collection"
          subtitle="Lo-Fi results from the Audius open catalogue"
          sourceLabel="Audius"
          state={lofiCollection}
        />

        <ProviderCollection
          title="Trending Music Edits"
          subtitle="Edit-format results ordered by provider relevance (no invented rankings)"
          sourceLabel="Live providers"
          state={trendingEdits}
        />

        <CatalogueCollection
          title="Featured Music"
          subtitle="Editorially featured genres from the Firestore taxonomy"
          tracks={featuredTracks}
          emptyMessage="No featured entries yet — mark genres as featured in Admin → Genres."
        />
      </div>
    </div>
  );
}
