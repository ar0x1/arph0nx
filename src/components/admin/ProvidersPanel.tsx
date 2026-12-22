import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/appContext';
import { listProviderConfigs, setProviderEnabled, logAdminAction } from '../../services/adminService';
import { PROVIDER_ADAPTER_REGISTRY } from '../../providers/providerInterfaces';
import { ProviderStatusPanel } from '../ProviderStatusPanel';
import type { ProviderConfigRecord } from '../../types/models';
import { SectionHeader } from '../ui/SectionHeader';
import { EmptyState, LoadingState } from '../ui/States';

interface Props {
  notify?: (msg: string) => void;
}

/**
 * Provider Management (Milestone 6 §11): live connection tests, adapter
 * registry, and per-provider enable/disable (disabling never deletes the
 * historical catalogue records). Credentials are never displayed or stored —
 * config presence is never claimed as a connection.
 */
export function ProvidersPanel({ notify }: Props) {
  const app = useApp();
  const [docs, setDocs] = useState<ProviderConfigRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setDocs(await listProviderConfigs(20));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (p: ProviderConfigRecord) => {
    if (!app.user) return;
    setBusy(true);
    try {
      const enabling = p.status === 'disabled';
      await setProviderEnabled(p.id, enabling);
      await logAdminAction({
        actorId: app.user.uid,
        action: enabling ? 'provider_enable' : 'provider_disable',
        targetCollection: 'providers',
        targetId: p.id,
        summary: `${enabling ? 'Enabled' : 'Disabled'} provider integration "${p.name}" — catalogue records preserved`,
        changeSummary: `status: ${p.status} → ${enabling ? 'configured_unverified' : 'disabled'}`,
      });
      notify?.(
        `${p.name} ${enabling ? 'enabled (config present — run a connection test)' : 'disabled'}. Historical catalogue entries are untouched.`
      );
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Provider update failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState message="Loading provider registry…" />;

  return (
    <div className="space-y-7">
      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Live provider status"
          subtitle="Audius + YouTube connection state, quota usage, and manual connection tests. No credential values are ever displayed; a configured key is never presented as a verified connection."
        />
        <ProviderStatusPanel />
        <p className="text-[11px] text-[#737373] leading-relaxed border-t border-[#1F1F1F] pt-3">
          Discovery items imported from providers land in the catalogue as{' '}
          <span className="font-mono text-[#B3B3B3]">pending</span> entries — approve or reject
          them under Pending Submissions. Nothing is ever auto-published or bulk-imported.
        </p>
      </div>

      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Adapter registry"
          subtitle="Adapter contract — read-only integrations; nothing paid is enabled."
        />
        <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
          {PROVIDER_ADAPTER_REGISTRY.map((provider) => (
            <div key={provider.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#F5F5F5]">{provider.displayName}</p>
                <p className="text-xs text-[#9E9E9E] mt-1 max-w-xl leading-relaxed">
                  {provider.notes}
                </p>
              </div>
              <span className="font-mono text-xs text-[#B3B3B3] shrink-0">{provider.status}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <SectionHeader
          as="h3"
          title="Provider registry documents"
          subtitle="Enable/disable an integration without deleting its historical catalogue records."
          meta={`${docs.length} in /providers`}
        />
        {docs.length === 0 ? (
          <EmptyState message="No /providers documents yet — the adapter registry above is the source of truth until providers are provisioned." />
        ) : (
          <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
            {docs.map((p) => (
              <div key={p.id} className="py-3 px-1 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-[#F5F5F5]">
                    {p.name}
                    {p.status === 'disabled' && (
                      <span className="font-mono text-[9px] uppercase tracking-widest border border-[#5C4A1E] text-[#F0C28F] px-1 ml-1.5">
                        disabled
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-[#9E9E9E] font-mono">
                    {p.status} · native={String(p.supportsNativeAudio)} · embed=
                    {String(p.supportsEmbed)} · creds={String(p.requiresCredentials)} · attribution=
                    {String(p.attributionRequired)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggle(p)}
                  className="px-3 py-1.5 border border-[#3A3A3A] text-[10px] font-mono uppercase tracking-widest text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] disabled:opacity-50 cursor-pointer"
                >
                  {p.status === 'disabled' ? 'Enable' : 'Disable'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
