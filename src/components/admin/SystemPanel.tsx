import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import {
  getSystemSettingsDoc,
  updateSystemSettings,
  logAdminAction,
  type SystemSettingsDoc,
} from '../../services/adminService';
import { runFirestoreVerification, type DiagnosticReport } from '../../services/seedService';
import { SectionHeader } from '../ui/SectionHeader';
import { LoadingState } from '../ui/States';

interface Props {
  notify?: (msg: string) => void;
}

/**
 * System Settings (Milestone 6 §11 + §4): live connection diagnostics,
 * catalogue load status, and the platform toggle document. AI thresholds are
 * legacy Phase-0 knobs displayed read-only — there is no AI in the pipeline
 * (user submissions are forced to aiConfidence 0 by the security rules).
 */
export function SystemPanel({ notify }: Props) {
  const app = useApp();
  const [settings, setSettings] = useState<SystemSettingsDoc | null>(null);
  const [draft, setDraft] = useState<SystemSettingsDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [diag, setDiag] = useState<DiagnosticReport | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const doc = await getSystemSettingsDoc();
      setSettings(doc);
      setDraft(doc);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async () => {
    if (!draft || !app.user) return;
    setBusy(true);
    try {
      const before = settings;
      await updateSystemSettings(
        draft.id,
        {
          allowUserSubmissions: draft.allowUserSubmissions,
          maintenanceMode: draft.maintenanceMode,
          aiAutoApproveThreshold: draft.aiAutoApproveThreshold,
          aiQueueThreshold: draft.aiQueueThreshold,
        },
        app.user.uid
      );
      await logAdminAction({
        actorId: app.user.uid,
        action: 'system_settings_update',
        targetCollection: 'systemSettings',
        targetId: draft.id,
        summary: 'Updated platform settings',
        changeSummary: `submissions: ${before?.allowUserSubmissions}→${draft.allowUserSubmissions}; maintenance: ${before?.maintenanceMode}→${draft.maintenanceMode}`,
      });
      notify?.('Platform settings saved.');
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Settings update failed.');
    } finally {
      setBusy(false);
    }
  };

  const runDiag = () => {
    setBusy(true);
    void runFirestoreVerification(app.user?.uid, app.user?.emailVerified)
      .then((report) => {
        setDiag(report);
        notify?.(report.publicReadOk ? 'Verification finished.' : report.error || 'Verification failed.');
      })
      .catch((err: unknown) =>
        notify?.(err instanceof Error ? err.message : 'Verification failed.')
      )
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-7">
      <div className="space-y-3">
        <SectionHeader as="h3" title="System status" />
        <div className="border border-[#2F2A26] bg-[#141312] p-6">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-[#908981]">Firestore connection</dt>
              <dd className="font-mono text-[#F4F0E7] mt-1">
                {app.connection
                  ? app.connection.connected
                    ? `OK (${app.connection.latencyMs}ms)`
                    : `FAIL — ${app.connection.error}`
                  : 'Checking…'}
              </dd>
            </div>
            <div>
              <dt className="text-[#908981]">Catalogue load</dt>
              <dd className="font-mono text-[#F4F0E7] mt-1">
                {app.loadingCatalog
                  ? 'loading…'
                  : `${app.tracks.length} rows · ${app.catalogError ? 'error' : 'ok'}`}
              </dd>
            </div>
            <div>
              <dt className="text-[#908981]">Demo content</dt>
              <dd className="font-mono text-[#F4F0E7] mt-1">
                {app.demoEnabled ? `enabled (${app.demoPref})` : 'disabled'}
              </dd>
            </div>
            <div>
              <dt className="text-[#908981]">Admin session</dt>
              <dd className="font-mono text-[#F4F0E7] mt-1">
                {app.user?.emailVerified ? `${app.user.email} (verified)` : 'not signed in'}
              </dd>
            </div>
          </dl>

          <div className="border-t border-[#2A2724] pt-4 mt-4">
            <button
              type="button"
              disabled={busy}
              onClick={runDiag}
              className="px-4 py-2 border border-[#F4F0E7] text-[#F4F0E7] text-xs font-semibold hover:bg-[#F4F0E7] hover:text-[#0C0B0A] disabled:opacity-50 cursor-pointer"
            >
              Run Firestore verification
            </button>
          </div>

          {diag && (
            <div className="border-t border-[#2A2724] pt-4 mt-4 text-xs font-mono text-[#D8D1C4] space-y-1">
              <p>connection: {diag.connectionOk ? 'OK' : 'FAIL'}</p>
              <p>public_read: {diag.publicReadOk ? 'OK' : 'FAIL'}</p>
              <p>active_genres_read: {diag.genresCount}</p>
              <p>approved_tracks_read: {diag.tracksCount}</p>
              <p>
                auth_write_read_delete:{' '}
                {diag.writeRoundTripOk === null
                  ? 'skipped'
                  : diag.writeRoundTripOk
                    ? 'OK'
                    : 'FAIL'}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Platform settings"
          subtitle="Feature toggles from the single /systemSettings document (admin-only writes; delete is disabled by rules). AI thresholds are legacy Phase-0 values kept for schema compatibility — no AI runs anywhere in arph0nx."
        />
        {loading ? (
          <LoadingState message="Loading settings…" />
        ) : !draft ? (
          <div className="border border-[#2F2A26] bg-[#141312] p-6 text-sm text-[#A7A094]">
            No /systemSettings document exists yet. Create one from the Firebase Console with the
            shape documented in DATABASE_SCHEMA.md (rules require the exact field set; document
            creation is admin-only).
          </div>
        ) : (
          <div className="border border-[#2F2A26] bg-[#141312] p-6 space-y-4">
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-xs text-[#B6AFA2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowUserSubmissions}
                  onChange={(e) => setDraft({ ...draft, allowUserSubmissions: e.target.checked })}
                  className="accent-[#F4F0E7]"
                />
                Allow user submissions
              </label>
              <label className="flex items-center gap-2 text-xs text-[#B6AFA2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.maintenanceMode}
                  onChange={(e) => setDraft({ ...draft, maintenanceMode: e.target.checked })}
                  className="accent-[#F4F0E7]"
                />
                Maintenance mode
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[#7A746C]">
                  AI auto-approve threshold (legacy, unused — AI is off)
                </span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled
                  value={draft.aiAutoApproveThreshold}
                  className="w-full bg-[#1A1817] border border-[#3B3733] text-[#7A746C] text-sm px-3 py-2 opacity-60"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[#7A746C]">
                  AI queue threshold (legacy, unused — AI is off)
                </span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled
                  value={draft.aiQueueThreshold}
                  className="w-full bg-[#1A1817] border border-[#3B3733] text-[#7A746C] text-sm px-3 py-2 opacity-60"
                />
              </label>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveSettings()}
                className="px-5 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving…' : 'Save settings'}
              </button>
              <span className="font-mono text-[10px] text-[#7A746C]">
                doc {draft.id} · updatedBy {draft.updatedBy ? `${draft.updatedBy.slice(0, 10)}…` : '—'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
