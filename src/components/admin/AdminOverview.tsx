import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import { getAdminStats, listAdminActions, listProviderConfigs } from '../../services/adminService';
import { formatStat, type AdminStats } from '../../services/adminPolicy';
import { PROVIDER_ADAPTER_REGISTRY } from '../../providers/providerInterfaces';
import type { AdminAuditEntry, ProviderConfigRecord } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';

interface Props {
  notify?: (msg: string) => void;
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-[#262626] bg-[#0F0F0F] p-4">
      <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">{label}</p>
      <p className="text-2xl font-extrabold text-[#F5F5F5] font-display tabular-nums mt-1">
        {value}
      </p>
      {hint && <p className="text-[11px] text-[#9E9E9E] mt-1">{hint}</p>}
    </div>
  );
}

function formatLogTime(entry: AdminAuditEntry): string {
  const ts = entry.createdAt as { toDate?: () => Date; seconds?: number } | null;
  try {
    if (ts && typeof ts.toDate === 'function') return ts.toDate().toISOString().slice(0, 16).replace('T', ' ');
    if (ts && typeof ts.seconds === 'number') {
      return new Date(ts.seconds * 1000).toISOString().slice(0, 16).replace('T', ' ');
    }
  } catch {
    // fall through
  }
  return '—';
}

/**
 * Admin Overview (Milestone 6 §4) — real Firestore-derived statistics via
 * bounded aggregate counts, provider status, and recent audit activity.
 * Never invents numbers: unknown counts render as "—".
 */
export function AdminOverview({ notify }: Props) {
  const app = useApp();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [activity, setActivity] = useState<AdminAuditEntry[]>([]);
  const [providerDocs, setProviderDocs] = useState<ProviderConfigRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, acts, provs] = await Promise.all([
        getAdminStats(),
        listAdminActions(6).catch(() => [] as AdminAuditEntry[]),
        listProviderConfigs(10).catch(() => [] as ProviderConfigRecord[]),
      ]);
      setStats(s);
      setActivity(acts);
      setProviderDocs(provs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load overview statistics.');
      notify?.('Overview statistics unavailable.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !stats) return <LoadingState message="Loading admin statistics…" />;
  if (error && !stats) return <EmptyState message={error} />;

  const s = stats;
  const disabledProviders = providerDocs.filter((p) => p.status === 'disabled');

  return (
    <div className="space-y-7">
      <SectionHeader
        as="h3"
        title="Platform overview"
        subtitle="Exact Firestore aggregate counts (standard queries — no paid tier). Unknown values render as “—”; nothing here is estimated or invented."
        action={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="px-3 py-1.5 border border-[#3A3A3A] text-[10px] font-mono uppercase tracking-widest text-[#B3B3B3] hover:text-[#F5F5F5] hover:border-[#F5F5F5] disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Approved tracks"
          value={formatStat(s?.approved ?? null, false)}
          hint="Public catalogue"
        />
        <StatCard label="Pending submissions" value={formatStat(s?.pending ?? null, false)} hint="Awaiting review" />
        <StatCard label="Rejected entries" value={formatStat(s?.rejected ?? null, false)} hint="Kept for audit" />
        <StatCard label="Flagged" value={formatStat(s?.flagged ?? null, false)} hint="Needs a second look" />
        <StatCard label="Archived" value={formatStat(s?.archived ?? null, false)} hint="Pulled from public view" />
        <StatCard label="Artists" value={formatStat(s?.artists ?? null, false)} hint="Artist registry" />
        <StatCard label="Active genres" value={formatStat(s?.activeGenres ?? null, false)} hint="Taxonomy live" />
        <StatCard label="Public playlists" value={formatStat(s?.publicPlaylists ?? null, false)} hint="Browseable" />
        <StatCard label="Open reports" value={formatStat(s?.openReports ?? null, false)} hint="User-filed issues" />
        <StatCard
          label="Providers enabled"
          value={`${PROVIDER_ADAPTER_REGISTRY.filter((p) => p.status !== 'planned').length}/${PROVIDER_ADAPTER_REGISTRY.length}`}
          hint="Adapter registry"
        />
        <StatCard
          label="Provider docs disabled"
          value={String(disabledProviders.length)}
          hint={disabledProviders.length > 0 ? disabledProviders.map((p) => p.name).join(', ') : 'None disabled'}
        />
        <StatCard
          label="Signed in as"
          value={app.user?.emailVerified ? 'verified' : '—'}
          hint={app.user?.email ?? 'no session'}
        />
      </div>

      <div className="space-y-3">
        <SectionHeader as="h3" title="Provider connection status" subtitle="Live adapter registry — config presence is never claimed as a connection." />
        <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
          {PROVIDER_ADAPTER_REGISTRY.map((p) => (
            <div key={p.id} className="py-3 px-1 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F5F5F5]">{p.displayName}</p>
                <p className="text-[11px] text-[#9E9E9E] truncate">{p.notes}</p>
              </div>
              <span className="font-mono text-[11px] text-[#B3B3B3] shrink-0">{p.status}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Recent administrative activity"
          subtitle="Newest entries from the append-only /adminLogs collection (immutable — admins cannot edit or delete them)."
          meta={`${activity.length} shown`}
        />
        {activity.length === 0 ? (
          <EmptyState message="No administrative actions recorded yet." />
        ) : (
          <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
            {activity.map((e) => (
              <div key={e.id} className="py-3 px-1 space-y-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm text-[#F5F5F5]">
                    <span className="font-mono text-[11px] text-[#A3A3A3]">{e.action}</span>
                    {' · '}
                    <span className="font-mono text-[11px] text-[#737373]">
                      {e.targetCollection}/{e.targetId}
                    </span>
                  </p>
                  <span className="font-mono text-[10px] text-[#737373]">{formatLogTime(e)}</span>
                </div>
                <p className="text-[11px] text-[#9E9E9E]">{e.summary}</p>
                {e.reason && <p className="text-[11px] text-[#B3B3B3]">Reason: {e.reason}</p>}
                {e.changeSummary && (
                  <p className="font-mono text-[10px] text-[#737373]">{e.changeSummary}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
