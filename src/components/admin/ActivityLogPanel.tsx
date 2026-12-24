import { useCallback, useEffect, useState } from 'react';
import { listAdminActions } from '../../services/adminService';
import type { AdminAuditEntry } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';

function formatTime(entry: AdminAuditEntry): string {
  const ts = entry.createdAt as { toDate?: () => Date; seconds?: number } | null;
  try {
    if (ts && typeof ts.toDate === 'function') {
      return ts.toDate().toISOString().slice(0, 19).replace('T', ' ');
    }
    if (ts && typeof ts.seconds === 'number') {
      return new Date(ts.seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
    }
  } catch {
    // fall through
  }
  return '—';
}

/**
 * Activity Logs (Milestone 6 §13): read-only view of the append-only
 * /adminLogs collection — admin UID, action, affected item, timestamp,
 * reason, and previous→updated values. Entries are immutable (rules:
 * update/delete always false) and no unnecessary private data is stored.
 */
export function ActivityLogPanel() {
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await listAdminActions(30));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingState message="Loading activity logs…" />;

  return (
    <div className="space-y-5">
      <SectionHeader
        as="h3"
        title="Activity logs"
        subtitle="Append-only audit trail: who did what, to which item, when, why, and what changed. Immutable under Firestore Security Rules — admins can append and read, never edit or delete. Bounded to the 30 newest entries (no listeners)."
        meta={`${entries.length} entries`}
        action={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="px-3 py-1.5 border border-[#423D39] text-[10px] font-mono uppercase tracking-widest text-[#B6AFA2] hover:text-[#F4F0E7] hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
          >
            Refresh
          </button>
        }
      />

      {entries.length === 0 ? (
        <EmptyState message="No administrative actions recorded yet." />
      ) : (
        <div className="border border-[#2F2A26] divide-y divide-[#242221] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2F2A26]">
                <th className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C] px-3 py-2">
                  Time
                </th>
                <th className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C] px-3 py-2">
                  Admin
                </th>
                <th className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C] px-3 py-2">
                  Action
                </th>
                <th className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C] px-3 py-2">
                  Target
                </th>
                <th className="font-mono text-[9px] uppercase tracking-widest text-[#7A746C] px-3 py-2">
                  Summary / Reason / Change
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="align-top hover:bg-[#1A1817]">
                  <td className="font-mono text-[10px] text-[#A29B8F] px-3 py-2.5 whitespace-nowrap">
                    {formatTime(e)}
                  </td>
                  <td className="font-mono text-[10px] text-[#A7A094] px-3 py-2.5">
                    {e.actorId.slice(0, 10)}…
                  </td>
                  <td className="font-mono text-[10px] text-[#F4F0E7] px-3 py-2.5 whitespace-nowrap">
                    {e.action}
                  </td>
                  <td className="font-mono text-[10px] text-[#7A746C] px-3 py-2.5">
                    {e.targetCollection}/{e.targetId}
                  </td>
                  <td className="text-[11px] text-[#B6AFA2] px-3 py-2.5 min-w-[220px]">
                    <span className="text-[#A29B8F]">{e.summary}</span>
                    {e.reason && (
                      <span className="block text-[#F4F0E7] mt-0.5">Reason: {e.reason}</span>
                    )}
                    {e.changeSummary && (
                      <span className="block font-mono text-[10px] text-[#7A746C] mt-0.5">
                        {e.changeSummary}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
