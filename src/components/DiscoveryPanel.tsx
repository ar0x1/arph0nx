/**
 * DiscoveryPanel — the dedicated discovery control panel (Milestone 3 §5).
 *
 * One interface to search multiple providers: provider selector, genre,
 * language, content type, free-text search (debounced), latest/trending modes,
 * date range, bounded request limits, pagination (where providers support
 * it), and honest loading / empty / error / quota states.
 *
 * All requests go through MusicDiscoveryService (dedup + cache + quota
 * guards). Nothing is fabricated when a provider is disconnected.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search as SearchIcon } from 'lucide-react';
import { useApp } from '../app/appContext';
import { useDiscovery } from '../hooks/useDiscovery';
import {
  getDiscoverySettings,
  runDiscovery,
  saveDiscoverySettings,
  type DiscoveryItem,
  type DiscoveryMode,
  type DiscoveryQuery,
} from '../services/musicDiscoveryService';
import { getYtQuota } from '../providers/providerStatus';
import { SUPPORTED_LANGUAGES } from '../providers/genreMapping';
import { CONTENT_TYPE_LABELS, ContentType, type Track } from '../types/models';
import { SectionHeader } from './ui/SectionHeader';
import { EmptyState, ErrorState, LoadingState } from './ui/States';
import { DiscoveryCard } from './DiscoveryCard';
import { ImportWizardModal } from './ImportWizardModal';

interface DiscoveryPanelProps {
  /** Admin mode: import actions + duplicate flags against the catalogue. */
  showImport?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
}

const MODES: Array<{ key: DiscoveryMode; label: string; hint: string }> = [
  { key: 'search', label: 'Search', hint: 'Free-text search across selected providers' },
  { key: 'latest', label: 'Latest', hint: 'Newest first (provider publication dates)' },
  { key: 'trending', label: 'Trending', hint: 'Provider trending/relevance where supported' },
];

const LIMIT_OPTIONS = [5, 8, 12, 20];

function initialQueryParts() {
  return {
    text: '',
    provider: 'all' as 'all' | 'audius' | 'youtube',
    genreSlug: '',
    language: '',
    contentType: '' as ContentType | '',
    mode: 'search' as DiscoveryMode,
    dateFrom: '',
    dateTo: '',
  };
}

export function DiscoveryPanel({
  showImport = false,
  title = 'Discovery control panel',
  subtitle = 'Search every connected provider through one interface — results keep their original provider identity and are never fabricated when a provider is offline.',
  className = '',
}: DiscoveryPanelProps) {
  const app = useApp();
  const settings = getDiscoverySettings();

  const [form, setForm] = useState(initialQueryParts);
  const [debouncedText, setDebouncedText] = useState('');
  const [armed, setArmed] = useState(false);
  const [limit, setLimit] = useState(settings.limitPerProvider);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [extraItems, setExtraItems] = useState<DiscoveryItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [wizardItem, setWizardItem] = useState<DiscoveryItem | null>(null);
  const [quota, setQuota] = useState(getYtQuota());

  // Debounced search text (settings-driven).
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedText(form.text.trim()), settings.debounceMs);
    return () => window.clearTimeout(timer);
  }, [form.text, settings.debounceMs]);

  const query = useMemo<DiscoveryQuery>(
    () => ({
      text: debouncedText || undefined,
      providers: form.provider === 'all' ? undefined : [form.provider],
      genreSlug: form.genreSlug || undefined,
      language: form.language || undefined,
      contentType: form.contentType || undefined,
      mode: form.mode,
      dateFrom: form.dateFrom || undefined,
      dateTo: form.dateTo || undefined,
      limitPerProvider: limit,
    }),
    [debouncedText, form, limit]
  );

  const discovery = useDiscovery(query, {
    enabled: armed,
    catalogue: showImport ? app.tracks : undefined,
  });

  // Pagination cursor follows the latest outcomes; extras reset on new pages
  // of the same query (managed by loadMore below).
  useEffect(() => {
    const yt = discovery.outcomes.find((o) => o.provider === 'youtube');
    setNextCursor(yt?.nextCursor ?? null);
    setExtraItems([]);
  }, [discovery.outcomes, discovery.searchedAt]);

  useEffect(() => {
    setQuota(getYtQuota());
  }, [discovery.searchedAt]);

  const patchForm = useCallback((patch: Partial<ReturnType<typeof initialQueryParts>>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setArmed(true);
  }, []);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await runDiscovery(
        { ...query, cursors: { youtube: nextCursor } },
        { force: true }
      );
      setExtraItems((prev) => {
        const seen = new Set([...discovery.items, ...prev].map((i) => i.track.id));
        const fresh = page.items.filter((i) => !seen.has(i.track.id));
        return [...prev, ...fresh];
      });
      setNextCursor(page.outcomes.find((o) => o.provider === 'youtube')?.nextCursor ?? null);
      setQuota(getYtQuota());
    } catch {
      app.notify('Could not load the next page — try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  const allItems = useMemo(
    () => [...discovery.items, ...extraItems],
    [discovery.items, extraItems]
  );

  const failedOutcomes = discovery.outcomes.filter((o) => !o.ok);
  const fatal =
    discovery.error ??
    (discovery.outcomes.length > 0 &&
    failedOutcomes.length === discovery.outcomes.length &&
    !discovery.loading &&
    armed
      ? failedOutcomes[0].error ?? 'All providers failed.'
      : null);

  return (
    <section aria-label={title} className={className}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        action={
          <button
            type="button"
            onClick={() => {
              setArmed(true);
              discovery.reload();
              setQuota(getYtQuota());
            }}
            disabled={discovery.loading}
            aria-label="Refresh discovery results"
            className="p-2 border border-[#423D39] text-[#B6AFA2] hover:text-[#F4F0E7] hover:bg-[#171615] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait"
          >
            <RefreshCw
              className={`w-4 h-4 ${discovery.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
        }
      />

      {/* ── Controls ─────────────────────────────────────────────── */}
      <div className="mt-4 border border-[#2F2A26] bg-[#121111] p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <label className="sr-only" htmlFor="disc-search">
              Search by title, artist, or keyword
            </label>
            <div className="flex">
              <input
                id="disc-search"
                value={form.text}
                onChange={(e) => patchForm({ text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setArmed(true);
                    discovery.reload();
                  }
                }}
                placeholder="Search by track title, artist, or keyword…"
                className="flex-1 min-w-0 bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-sm px-3 py-2.5 border-r-0 focus:outline-none focus:border-[#F4F0E7]"
              />
              <button
                type="button"
                onClick={() => {
                  setArmed(true);
                  discovery.reload();
                }}
                className="px-4 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <SearchIcon className="w-3.5 h-3.5" aria-hidden="true" />
                Search
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                title={m.hint}
                onClick={() => patchForm({ mode: m.key })}
                className={`px-3 py-2 border font-mono text-[10px] uppercase tracking-widest transition-colors cursor-pointer ${
                  form.mode === m.key
                    ? 'bg-[#F4F0E7] text-[#0C0B0A] border-[#F4F0E7]'
                    : 'border-[#3B3733] text-[#B6AFA2] hover:border-[#F4F0E7] hover:text-[#F4F0E7]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              Provider
            </span>
            <select
              value={form.provider}
              onChange={(e) =>
                patchForm({ provider: e.target.value as 'all' | 'audius' | 'youtube' })
              }
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            >
              <option value="all">All providers</option>
              <option value="audius">Audius</option>
              <option value="youtube">YouTube</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              Genre
            </span>
            <select
              value={form.genreSlug}
              onChange={(e) => patchForm({ genreSlug: e.target.value })}
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            >
              <option value="">All genres</option>
              {app.genres.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              Language
            </span>
            <select
              value={form.language}
              onChange={(e) => patchForm({ language: e.target.value })}
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            >
              <option value="">All languages</option>
              {(SUPPORTED_LANGUAGES as readonly string[]).map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              Content type
            </span>
            <select
              value={form.contentType}
              onChange={(e) => patchForm({ contentType: e.target.value as ContentType | '' })}
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            >
              <option value="">All types</option>
              {(Object.keys(CONTENT_TYPE_LABELS) as ContentType[]).map((ct) => (
                <option key={ct} value={ct}>
                  {CONTENT_TYPE_LABELS[ct]}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              From date
            </span>
            <input
              type="date"
              value={form.dateFrom}
              onChange={(e) => patchForm({ dateFrom: e.target.value })}
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
              To date
            </span>
            <input
              type="date"
              value={form.dateTo}
              onChange={(e) => patchForm({ dateTo: e.target.value })}
              className="w-full bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-2"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="disc-limit"
              className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]"
            >
              Results / provider
            </label>
            <select
              id="disc-limit"
              value={limit}
              onChange={(e) => {
                const next = Number(e.target.value);
                setLimit(next);
                saveDiscoverySettings({ limitPerProvider: next });
                setArmed(true);
              }}
              className="bg-[#1A1817] border border-[#3B3733] text-[#F4F0E7] text-xs px-2 py-1.5"
            >
              {LIMIT_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setForm(initialQueryParts());
                setDebouncedText('');
                setArmed(false);
                setExtraItems([]);
              }}
              className="px-2.5 py-1.5 border border-[#3B3733] text-[#B6AFA2] hover:text-[#F4F0E7] font-mono text-[9px] uppercase tracking-widest cursor-pointer"
            >
              Reset
            </button>
          </div>

          <p className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C]">
            YouTube quota today: {quota.used}/{quota.cap} units · debounced{' '}
            {settings.debounceMs}ms · cached 10 min
          </p>
        </div>
      </div>

      {/* ── Outcome summary ──────────────────────────────────────── */}
      {discovery.outcomes.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {discovery.outcomes.map((o) => (
            <span
              key={o.provider}
              className={`px-2 py-1 border font-mono text-[9px] uppercase tracking-widest ${
                o.ok
                  ? 'border-[#1E5C36] text-[#8FE0AC]'
                  : o.errorKind === 'not_configured'
                    ? 'border-[#5C4A1E] text-[#F0C28F]'
                    : 'border-[#5C1E1E] text-[#FF9C9C]'
              }`}
            >
              {o.provider}: {o.ok ? `${o.itemCount} results` : (o.error ?? 'failed')}
            </span>
          ))}
          {discovery.searchedAt ? (
            <span className="px-2 py-1 border border-[#35312E] text-[#7A746C] font-mono text-[9px] uppercase tracking-widest">
              {discovery.durationMs}ms
            </span>
          ) : null}
        </div>
      ) : null}

      {discovery.warnings.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {discovery.warnings.map((w) => (
            <li key={w} className="text-[11px] text-[#F0C28F] leading-relaxed">
              ⚠ {w}
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── Results ──────────────────────────────────────────────── */}
      <div className="mt-4">
        {!armed ? (
          <EmptyState
            message="Set filters, type a query, or pick a mode (Search / Latest / Trending) to search connected providers. Nothing is requested until you do — no quota is spent on page load."
            className="border-[#2F2A26]"
          />
        ) : discovery.loading && allItems.length === 0 ? (
          <LoadingState message="Searching connected providers…" className="border-[#2F2A26]" />
        ) : fatal ? (
          <ErrorState
            message={fatal}
            action={
              <button
                type="button"
                onClick={() => {
                  setArmed(true);
                  discovery.reload();
                }}
                className="shrink-0 px-3 py-1.5 border border-[#F4F0E7] bg-[#F4F0E7] text-[#0C0B0A] font-mono text-[10px] font-bold uppercase tracking-widest cursor-pointer"
              >
                Retry
              </button>
            }
            className="border-[#5B554F]"
          />
        ) : allItems.length === 0 ? (
          <EmptyState
            message="No results matched these filters on the connected providers. Try broadening the query — filters use provider metadata, so language/date filters only match what providers report."
            className="border-[#2F2A26]"
          />
        ) : (
          <>
            <div className="grid gap-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {allItems.map((item) => (
                <DiscoveryCard
                  key={item.track.id}
                  item={item}
                  queue={allItems}
                  sourceLabel="Discovery"
                  showImport={showImport}
                  onImport={setWizardItem}
                />
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
              {nextCursor ? (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="px-5 py-2.5 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
                >
                  {loadingMore ? 'Loading…' : 'Load more (YouTube page)'}
                </button>
              ) : (
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#7A746C]">
                  End of bounded results · Audius serves a single page per search
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <ImportWizardModal
        item={wizardItem}
        onClose={() => setWizardItem(null)}
        onImported={() => {
          app.reloadCatalog();
        }}
      />
    </section>
  );
}
