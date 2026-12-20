/**
 * ProviderStatusPanel — connection/config/quota dashboard for Audius and
 * YouTube Data API v3 (Admin → Providers, and a compact copy in Settings).
 *
 * Shows: configured state, last success, last error, available functionality,
 * YouTube daily quota usage, and a manual "test connection" action.
 * NEVER displays credential values — only whether a key is present.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  PROVIDER_ADAPTER_REGISTRY,
  getYouTubeApiKey,
} from '../providers/providerInterfaces';
import {
  YT_DAILY_CAP,
  YT_SEARCH_UNITS,
  getProviderHealth,
  getYtQuota,
  type ProviderHealth,
} from '../providers/providerStatus';
import { audiusProvider } from '../providers/audius/AudiusProvider';
import { youtubeProvider } from '../providers/youtube/YouTubeProvider';

interface ProviderStatusPanelProps {
  compact?: boolean;
  className?: string;
}

interface TestState {
  provider: 'audius' | 'youtube';
  ok: boolean;
  message: string;
}

const FUNCTIONALITY: Record<'audius' | 'youtube', string[]> = {
  audius: [
    'Search tracks · trending · genre discovery',
    'Artist search + profiles + artist tracks',
    'Official stream playback (no download/rehost)',
    'No API key required (read-only)',
  ],
  youtube: [
    'Targeted music searches (category 10) + metadata',
    'Channel info + official embedded player playback',
    'Quota-guarded: ~100 units per search, 5,000/day safety cap',
    'Key present only when VITE_YOUTUBE_DATA_API_KEY is set',
  ],
};

function statusDot(color: string): string {
  return `inline-block w-2 h-2 rounded-full ${color}`;
}

export function ProviderStatusPanel({ compact = false, className = '' }: ProviderStatusPanelProps) {
  const [health, setHealth] = useState<Partial<Record<'audius' | 'youtube', ProviderHealth>>>({});
  const [quota, setQuota] = useState(getYtQuota());
  const [testing, setTesting] = useState<'audius' | 'youtube' | null>(null);
  const [testResult, setTestResult] = useState<TestState | null>(null);

  const refresh = useCallback(() => {
    setHealth(getProviderHealth());
    setQuota(getYtQuota());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const runTest = async (provider: 'audius' | 'youtube') => {
    setTesting(provider);
    setTestResult(null);
    try {
      const result =
        provider === 'audius'
          ? await audiusProvider.testConnection()
          : await youtubeProvider.testConnection();
      setTestResult({ provider, ...result });
    } catch (err) {
      setTestResult({
        provider,
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTesting(null);
      refresh();
    }
  };

  const ytConfigured = Boolean(getYouTubeApiKey());
  const audiusHealth = health.audius;
  const youtubeHealth = health.youtube;
  const quotaPct = Math.min(100, Math.round((quota.used / quota.cap) * 100));

  if (compact) {
    return (
      <div className={`border border-[#262626] bg-[#0E0E0E] p-4 space-y-3 ${className}`}>
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
          Live providers
        </p>
        <ul className="space-y-2 text-xs">
          <li className="flex items-center justify-between gap-3">
            <span className="text-[#D4D4D4]">
              {statusDot('bg-[#3ECF6A]')} Audius — connected (keyless)
            </span>
            <span className="font-mono text-[10px] text-[#737373] uppercase shrink-0">
              {audiusHealth?.lastSuccessAt
                ? `ok ${audiusHealth.lastSuccessAt.slice(0, 16).replace('T', ' ')}`
                : 'no calls yet'}
            </span>
          </li>
          <li className="flex items-center justify-between gap-3">
            <span className="text-[#D4D4D4]">
              {statusDot(ytConfigured ? 'bg-[#3ECF6A]' : 'bg-[#F5B83D]')} YouTube —{' '}
              {ytConfigured ? 'configured' : 'not configured'}
            </span>
            <span className="font-mono text-[10px] text-[#737373] uppercase shrink-0">
              {quota.used}/{quota.cap} units today
            </span>
          </li>
        </ul>
        {!ytConfigured ? (
          <p className="text-[11px] text-[#9E9E9E] leading-relaxed">
            YouTube search is disabled until you add a referrer-restricted{' '}
            <code className="font-mono text-[#F5F5F5]">VITE_YOUTUBE_DATA_API_KEY</code> — steps in
            PROVIDER_SETUP.md. Audius needs no key.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`space-y-5 ${className}`}>
      {(
        [
          {
            key: 'audius' as const,
            name: 'Audius Open API',
            configured: true,
            configuredLabel: 'Connected · keyless read-only',
            health: audiusHealth,
          },
          {
            key: 'youtube' as const,
            name: 'YouTube Data API v3',
            configured: ytConfigured,
            configuredLabel: ytConfigured
              ? 'Configured · referrer-restricted key present'
              : 'Disconnected · API key missing',
            health: youtubeHealth,
          },
        ]
      ).map((p) => {
        const registry = PROVIDER_ADAPTER_REGISTRY.find((r) => r.id === p.key);
        const result = testResult?.provider === p.key ? testResult : null;
        return (
          <section
            key={p.key}
            className="border border-[#262626] bg-[#0E0E0E] p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`font-mono text-[10px] uppercase tracking-widest px-2 py-0.5 border ${
                      p.key === 'audius'
                        ? 'bg-[#1B6BE5] text-white border-[#1B6BE5]'
                        : 'bg-[#FF0033] text-white border-[#FF0033]'
                    }`}
                  >
                    {p.name}
                  </span>
                  <span className="text-xs text-[#B3B3B3]">
                    {statusDot(p.configured ? 'bg-[#3ECF6A]' : 'bg-[#F5B83D]')}{' '}
                    {p.configuredLabel}
                  </span>
                </div>
                <p className="text-xs text-[#9E9E9E] leading-relaxed">{registry?.notes}</p>
              </div>
              <button
                type="button"
                onClick={() => void runTest(p.key)}
                disabled={testing !== null}
                className="shrink-0 px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait flex items-center gap-2"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${testing === p.key ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {testing === p.key ? 'Testing…' : 'Test connection'}
              </button>
            </div>

            {result ? (
              <p
                role="status"
                className={`text-xs leading-relaxed border px-3 py-2 ${
                  result.ok
                    ? 'border-[#1E5C36] bg-[#0F1F15] text-[#8FE0AC]'
                    : 'border-[#5C3A1E] bg-[#1F1610] text-[#F0C28F]'
                }`}
              >
                {result.ok ? '✓ ' : '✕ '}
                {result.message}
                {p.key === 'youtube' && result.ok
                  ? ` · counted ${YT_SEARCH_UNITS} quota units`
                  : ''}
              </p>
            ) : null}

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Last success
                </dt>
                <dd className="text-[#D4D4D4] mt-1 tabular-nums">
                  {p.health?.lastSuccessAt ? p.health.lastSuccessAt.slice(0, 16).replace('T', ' ') : '—'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Requests
                </dt>
                <dd className="text-[#D4D4D4] mt-1 tabular-nums">
                  {p.health?.requestCount ?? 0} ok · {p.health?.errorCount ?? 0} err
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                  Last error
                </dt>
                <dd className="text-[#D4D4D4] mt-1 break-words">
                  {p.health?.lastError ? (
                    <span className="text-[#F0C28F]">{p.health.lastError}</span>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
            </dl>

            {p.key === 'youtube' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
                    Daily quota (local counter)
                  </span>
                  <span className="font-mono text-[10px] text-[#B3B3B3] tabular-nums">
                    {quota.used} / {quota.cap} units · resets midnight PT
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={quotaPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="YouTube API quota used today"
                  className="h-2 bg-[#1A1A1A] border border-[#262626] overflow-hidden"
                >
                  <div
                    className={`h-full transition-all ${
                      quotaPct > 80 ? 'bg-[#FF6B6B]' : quotaPct > 50 ? 'bg-[#F5B83D]' : 'bg-[#3ECF6A]'
                    }`}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#737373]">
                  Google's default quota is {YT_DAILY_CAP * 2} units/day; arph0nx self-caps at{' '}
                  {YT_DAILY_CAP} to leave headroom. Each search costs {YT_SEARCH_UNITS} units and
                  results are cached for 20 minutes.
                </p>
              </div>
            ) : null}

            <div>
              <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373] mb-1.5">
                Available functionality
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {FUNCTIONALITY[p.key].map((f) => (
                  <li
                    key={f}
                    className="px-2 py-0.5 border border-[#2E2E2E] text-[11px] text-[#B3B3B3]"
                  >
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}

      <p className="text-[11px] text-[#737373] leading-relaxed">
        Credentials are never shown or stored here — YouTube only reports whether a key is present
        in the build environment. Setup, restrictions, and troubleshooting:{' '}
        <span className="font-mono text-[#B3B3B3]">PROVIDER_SETUP.md</span> in the repository.
      </p>
    </div>
  );
}
