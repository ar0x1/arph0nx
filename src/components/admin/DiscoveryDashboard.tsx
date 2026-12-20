/**
 * DiscoveryDashboard — dedicated Music Discovery section inside the admin
 * console (Milestone 3 §12).
 *
 * Shows: connected provider status (real, never faked), the discovery search
 * panel with import workflow, latest discovery searches (activity log),
 * pending/approved/rejected pipeline counts, duplicate-detection results,
 * quota/error warnings, and the last successful provider request.
 */

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import { DiscoveryPanel } from '../DiscoveryPanel';
import { ProviderStatusPanel } from '../ProviderStatusPanel';
import {
  clearDiscoveryLog,
  listDiscoveryLog,
  type DiscoveryLogEntry,
} from '../../services/discoveryLog';
import { clearDiscoveryCache } from '../../services/musicDiscoveryService';
import { listTracksByModeration } from '../../services/trackService';
import { scanCatalogueDuplicates, type DuplicateGroup } from '../../services/duplicateDetection';
import { getProviderHealth, getYtQuota } from '../../providers/providerStatus';
import { ModerationStatus } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';

interface DiscoveryDashboardProps {
  onOpenSection: (section: 'overview' | 'submissions') => void;
}

export function DiscoveryDashboard({ onOpenSection }: DiscoveryDashboardProps) {
  const app = useApp();
  const [log, setLog] = useState<DiscoveryLogEntry[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [dupGroups, setDupGroups] = useState<DuplicateGroup[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [quota, setQuota] = useState(getYtQuota());

  const refresh = useCallback(async () => {
    setLog(listDiscoveryLog(12));
    setQuota(getYtQuota());
    const [pending, approved, rejected] = await Promise.all([
      listTracksByModeration(ModerationStatus.PENDING, 50).catch(() => []),
      listTracksByModeration(ModerationStatus.APPROVED, 50).catch(() => []),
      listTracksByModeration(ModerationStatus.REJECTED, 50).catch(() => []),
    ]);
    setCounts({
      pending: pending.length,
      approved: approved.length,
      rejected: rejected.length,
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const health = getProviderHealth();
  const lastSuccess = [health.audius?.lastSuccessAt, health.youtube?.lastSuccessAt]
    .filter(Boolean)
    .sort()
    .pop();
  const lastError =
    health.youtube?.lastError ?? health.audius?.lastError ?? null;
  const quotaPct = Math.round((quota.used / quota.cap) * 100);

  const runScan = () => {
    setScanning(true);
    try {
      setDupGroups(scanCatalogueDuplicates(app.tracks));
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h3"
        title="Music discovery"
        subtitle="Search connected providers, review normalized results, import them as pending catalogue entries, and monitor activity, duplicates, and quota — all user-triggered, no background crawlers."
      />

      {/* ── Pipeline + warnings ─────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onOpenSection('submissions')}
          className="border border-[#262626] bg-[#0F0F0F] p-4 text-left hover:border-[#404040] transition-colors cursor-pointer"
        >
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Pending imports
          </p>
          <p className="text-2xl font-extrabold text-[#F5F5F5] tabular-nums mt-1">
            {counts.pending}
          </p>
          <p className="text-[11px] text-[#9E9E9E] mt-1">Open submissions →</p>
        </button>
        <button
          type="button"
          onClick={() => onOpenSection('overview')}
          className="border border-[#262626] bg-[#0F0F0F] p-4 text-left hover:border-[#404040] transition-colors cursor-pointer"
        >
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Approved (loaded)
          </p>
          <p className="text-2xl font-extrabold text-[#F5F5F5] tabular-nums mt-1">
            {counts.approved}
          </p>
          <p className="text-[11px] text-[#9E9E9E] mt-1">Open catalogue →</p>
        </button>
        <div className="border border-[#262626] bg-[#0F0F0F] p-4">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Rejected (loaded)
          </p>
          <p className="text-2xl font-extrabold text-[#F5F5F5] tabular-nums mt-1">
            {counts.rejected}
          </p>
          <p className="text-[11px] text-[#9E9E9E] mt-1">Kept for audit</p>
        </div>
        <div className="border border-[#262626] bg-[#0F0F0F] p-4">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Last provider success
          </p>
          <p className="text-sm font-semibold text-[#F5F5F5] tabular-nums mt-2">
            {lastSuccess ? lastSuccess.slice(0, 16).replace('T', ' ') : '—'}
          </p>
          <p className="text-[11px] text-[#9E9E9E] mt-1 truncate">
            {lastError ? (
              <span className="text-[#F0C28F]">Last error: {lastError.slice(0, 60)}</span>
            ) : (
              'No errors recorded'
            )}
          </p>
        </div>
      </div>

      {/* ── Quota warning ───────────────────────────────────────── */}
      <div
        className={`border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
          quotaPct > 80
            ? 'border-[#5C1E1E] bg-[#1F0F0F]'
            : quotaPct > 50
              ? 'border-[#5C4A1E] bg-[#1F1A10]'
              : 'border-[#262626] bg-[#0E0E0E]'
        }`}
      >
        <p className="text-xs text-[#D4D4D4]">
          YouTube quota used today:{' '}
          <span className="font-mono tabular-nums">
            {quota.used}/{quota.cap} units ({quotaPct}%)
          </span>{' '}
          — discovery pauses gracefully at the cap; results are cached 10 minutes.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              clearDiscoveryCache();
              setLog(listDiscoveryLog(12));
            }}
            className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
          >
            Clear result cache
          </button>
          <button
            type="button"
            onClick={() => {
              clearDiscoveryLog();
              setLog([]);
            }}
            className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
          >
            Clear activity log
          </button>
        </div>
      </div>

      {/* ── Provider status ─────────────────────────────────────── */}
      <div className="space-y-3">
        <SectionHeader as="h3" title="Connected providers" />
        <ProviderStatusPanel />
      </div>

      {/* ── Search & import ─────────────────────────────────────── */}
      <div className="border-t border-[#1F1F1F] pt-8">
        <DiscoveryPanel
          showImport
          title="Search & import"
          subtitle="Step 1–2 of the import workflow: search external providers and review normalized results. The import wizard then runs duplicate checks, source verification, genre/language assignment, and submits a pending entry."
        />
      </div>

      {/* ── Duplicates ──────────────────────────────────────────── */}
      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Duplicate detection"
          subtitle="Normalized identity scan over the loaded catalogue page (exact provider-id duplicates are blocked server-side)."
        />
        <button
          type="button"
          onClick={runScan}
          disabled={scanning}
          className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest cursor-pointer disabled:opacity-50"
        >
          {scanning ? 'Scanning…' : `Scan ${app.tracks.length} loaded entries`}
        </button>
        {dupGroups ? (
          dupGroups.length === 0 ? (
            <p className="text-xs text-[#8FE0AC]">✓ No identity duplicates found in this page.</p>
          ) : (
            <ul className="space-y-1.5">
              {dupGroups.map((g) => (
                <li
                  key={g.identity}
                  className="text-xs border border-[#5C4A1E] bg-[#1F1A10] px-3 py-2"
                >
                  <span className="text-[#F0C28F]">
                    ⚠ {g.tracks.length}× “{g.title}” by {g.artistName}
                    {g.crossProvider ? ' — cross-provider match, confirm manually' : ''}
                  </span>
                  <span className="block font-mono text-[10px] text-[#9E9E9E] mt-1">
                    {g.tracks
                      .map((t) => `${t.trackId} [${t.sourceProvider}:${t.externalProviderId}]`)
                      .join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>

      {/* ── Activity log ────────────────────────────────────────── */}
      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Latest discovery searches"
          subtitle="Browser-local activity log (last 12 shown) — discovery never runs in the background."
        />
        {log.length === 0 ? (
          <p className="text-xs text-[#737373]">
            No discovery searches from this browser yet — run one above.
          </p>
        ) : (
          <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
            {log.map((e, i) => (
              <div
                key={`${e.at}-${i}`}
                className="py-2.5 px-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]"
              >
                <span className="font-mono text-[10px] text-[#737373] tabular-nums shrink-0">
                  {e.at.slice(5, 16).replace('T', ' ')}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#B3B3B3] shrink-0">
                  {e.mode}
                </span>
                <span className="text-[#D4D4D4] min-w-0 flex-1 truncate">
                  {e.text || '(no text)'}
                  {e.genreSlug ? ` · ${e.genreSlug}` : ''}
                  {e.language ? ` · ${e.language}` : ''}
                </span>
                <span className="font-mono text-[10px] text-[#8FE0AC] shrink-0">
                  {e.resultCount} results
                </span>
                <span className="font-mono text-[10px] text-[#737373] shrink-0">
                  {e.okProviders}ok/{e.failedProviders}fail · {e.durationMs}ms
                </span>
                {e.error ? (
                  <span className="text-[#F0C28F] truncate max-w-full">{e.error}</span>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
