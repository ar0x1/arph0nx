/**
 * ProviderSection — renders a bounded provider result page with source
 * attribution badges, loading/empty/error/retry states, and (for admins)
 * the "save as pending catalogue entry" import action.
 *
 * Provider identity is preserved on every card (Audius / YouTube badges and
 * original-source links). Cards are local-only until imported + approved.
 */

import { useMemo, useState } from 'react';
import { ExternalLink, Play, RefreshCw } from 'lucide-react';
import { usePlayer } from '../player/playerContext';
import { useApp } from '../app/appContext';
import type { ProviderTracksState } from '../hooks/useProviderTracks';
import { importDiscoveredTrack } from '../services/trackService';
import type { ProviderTrackCandidate } from '../providers/providerInterfaces';
import { SectionHeader } from './ui/SectionHeader';
import { LoadingState, EmptyState, ErrorState } from './ui/States';

interface ProviderSectionProps {
  title: string;
  subtitle?: string;
  provider: 'audius' | 'youtube';
  state: ProviderTracksState;
  /** Extra note shown under the header (e.g. quota usage). */
  note?: string;
  className?: string;
}

const SOURCE_BADGE = {
  audius: { label: 'Audius', className: 'bg-[#1B6BE5] text-white border-[#1B6BE5]' },
  youtube: { label: 'YouTube', className: 'bg-[#FF0033] text-white border-[#FF0033]' },
} as const;

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function publishedYear(iso?: string): string {
  if (!iso) return '';
  const y = iso.slice(0, 4);
  return /^\d{4}$/.test(y) ? y : '';
}

export function ProviderSection({
  title,
  subtitle,
  provider,
  state,
  note,
  className = '',
}: ProviderSectionProps) {
  const player = usePlayer();
  const { user, notify, isAdmin } = useApp();
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());

  const badge = SOURCE_BADGE[provider];
  const adminUid = isAdmin && user?.uid ? user.uid : null;

  const candidateById = useMemo(() => {
    const map = new Map<string, ProviderTrackCandidate>();
    state.candidates.forEach((c, i) => {
      const t = state.tracks[i];
      if (t) map.set(t.id, c);
    });
    return map;
  }, [state.candidates, state.tracks]);

  const handleImport = async (index: number) => {
    const candidate = state.candidates[index];
    const track = state.tracks[index];
    if (!track || !adminUid) return;
    if (!candidate) {
      notify('Cached result is missing provider metadata — refresh the section and try again.');
      return;
    }
    setImportingId(track.id);
    try {
      const created = await importDiscoveredTrack(adminUid, candidate, {
        primaryGenre: track.primaryGenre,
      });
      setImportedIds((prev) => new Set(prev).add(track.id));
      notify(`Saved "${track.title}" as a pending catalogue entry — approve it in Admin → Catalogue.`);
      void created;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportingId(null);
    }
  };

  return (
    <section aria-label={title} className={className}>
      <SectionHeader
        title={title}
        meta={
          <span
            className={`font-mono text-[10px] uppercase tracking-widest px-2 py-0.5 border ${badge.className}`}
          >
            {badge.label}
          </span>
        }
        subtitle={subtitle}
        action={
          <button
            type="button"
            onClick={state.reload}
            disabled={state.loading}
            aria-label={`Refresh ${title}`}
            className="p-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait"
          >
            <RefreshCw className={`w-4 h-4 ${state.loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        }
      />

      {note ? (
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373] mt-2">
          {note}
          {state.fromCache ? ' · cached result (no quota spent)' : ''}
        </p>
      ) : null}

      <div className="mt-4">
        {state.loading && state.tracks.length === 0 ? (
          <LoadingState message={`Loading ${badge.label} results…`} className="border-[#262626]" />
        ) : state.error ? (
          <ErrorState
            message={`${
              state.errorKind === 'not_configured'
                ? `${badge.label} not configured. `
                : state.errorKind === 'quota'
                  ? `${badge.label} quota limit reached. `
                  : `Couldn't load ${badge.label} results. `
            }${state.error}`}
            action={
              <button
                type="button"
                onClick={state.reload}
                className="shrink-0 px-3 py-1.5 border border-[#F5F5F5] bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white transition-colors cursor-pointer"
              >
                Retry
              </button>
            }
            className="border-[#525252]"
          />
        ) : state.tracks.length === 0 ? (
          <EmptyState
            message={`No ${badge.label} results for this section — try refreshing or a different search.`}
            action={
              <button
                type="button"
                onClick={state.reload}
                className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest transition-colors cursor-pointer"
              >
                Refresh
              </button>
            }
            className="border-[#262626]"
          />
        ) : (
          <div className="grid gap-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {state.tracks.map((track, index) => {
              const candidate = state.candidates[index];
              const isImported = importedIds.has(track.id);
              const needsReview = candidate?.contentVerdict === 'uncertain';
              return (
                <article
                  key={track.id}
                  className="group relative border border-[#262626] bg-[#0C0C0C] hover:bg-[#121212] transition-colors flex flex-col"
                >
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
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1.5">
                      <span className={`px-1.5 py-0.5 border font-mono text-[9px] font-bold uppercase tracking-widest ${badge.className}`}>
                        {badge.label}
                      </span>
                      {needsReview ? (
                        <span className="px-1.5 py-0.5 bg-[#F5B83D] text-[#090909] border border-[#F5B83D] font-mono text-[9px] font-bold uppercase tracking-widest">
                          Needs review
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => player.playTrack(track, { queue: state.tracks, source: `${title} · ${badge.label}` })}
                      className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/45 transition-colors cursor-pointer"
                      aria-label={`Play ${track.title}`}
                    >
                      <span className="w-12 h-12 flex items-center justify-center bg-[#F5F5F5] text-[#090909] opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
                      </span>
                    </button>
                    <a
                      href={track.originalSourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="absolute bottom-2 right-2 p-1.5 bg-[#090909]/85 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                      aria-label={`Open original ${badge.label} source (new tab)`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="p-3 flex flex-col gap-1.5 flex-1">
                    <h3 className="text-sm font-semibold text-[#F5F5F5] leading-snug line-clamp-2" title={track.title}>
                      {track.title}
                    </h3>
                    <p className="text-xs text-[#9E9E9E] truncate" title={track.artistName}>
                      {track.artistName}
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[#737373] uppercase tracking-wider truncate">
                        {[formatDuration(track.durationSec), publishedYear(candidate?.publishedAt)]
                          .filter(Boolean)
                          .join(' · ') || track.primaryGenre}
                      </span>
                      <span className="font-mono text-[9px] text-[#737373] uppercase tracking-widest shrink-0">
                        {track.playbackMode === 'embed_video' ? 'Embed' : 'Source audio'}
                      </span>
                    </div>
                    {adminUid ? (
                      <button
                        type="button"
                        onClick={() => void handleImport(index)}
                        disabled={isImported || importingId === track.id}
                        className="mt-1 w-full px-3 py-2 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest border border-[#F5F5F5] hover:bg-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isImported
                          ? 'Saved as pending ✓'
                          : importingId === track.id
                            ? 'Saving…'
                            : 'Save to catalogue (pending)'}
                      </button>
                    ) : (
                      <span className="mt-1 font-mono text-[9px] text-[#737373] uppercase tracking-widest">
                        Not in catalogue · play from source
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
