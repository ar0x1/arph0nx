/**
 * Provider health + YouTube quota accounting (client-side, zero-cost).
 *
 * - Tracks last success / last error per provider for the status dashboard.
 * - Counts YouTube Data API units used per calendar day in localStorage so the
 *   default 10,000 units/day quota is never blown by careless UI retries.
 *   (search.list = 100 units, videos.list/channels.list = 1 unit each.)
 * - Never stores credentials — only whether a key is present.
 */

const HEALTH_KEY = 'arph0nx.providerHealth';
const YT_QUOTA_KEY = 'arph0nx.ytQuota';

/** YouTube search.list costs 100 units; keep a conservative daily ceiling. */
export const YT_SEARCH_UNITS = 100;
export const YT_DAILY_CAP = 5000; // 50 searches/day — half the default quota, leaves API-room.

export type ProviderKey = 'audius' | 'youtube';

export interface ProviderHealth {
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  requestCount: number;
  errorCount: number;
}

export interface YtQuotaDay {
  date: string;
  used: number;
  cap: number;
}

const emptyHealth = (): ProviderHealth => ({
  lastSuccessAt: null,
  lastErrorAt: null,
  lastError: null,
  requestCount: 0,
  errorCount: 0,
});

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private-mode storage failures are non-blocking.
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

type HealthMap = Partial<Record<ProviderKey, ProviderHealth>>;

export function getProviderHealth(): HealthMap {
  return safeRead<HealthMap>(HEALTH_KEY, {});
}

export function recordProviderSuccess(provider: ProviderKey): void {
  const map = getProviderHealth();
  const h = map[provider] ?? emptyHealth();
  h.lastSuccessAt = new Date().toISOString();
  h.requestCount += 1;
  map[provider] = h;
  safeWrite(HEALTH_KEY, map);
}

export function recordProviderError(provider: ProviderKey, kind: string, detail: string): void {
  const map = getProviderHealth();
  const h = map[provider] ?? emptyHealth();
  h.lastErrorAt = new Date().toISOString();
  h.lastError = `${kind}: ${detail}`.slice(0, 300);
  h.errorCount += 1;
  map[provider] = h;
  safeWrite(HEALTH_KEY, map);
}

/** Reset counters (used by the dashboard "clear" action). */
export function clearProviderHealth(): void {
  safeWrite(HEALTH_KEY, {});
}

export function getYtQuota(): YtQuotaDay {
  const q = safeRead<YtQuotaDay | null>(YT_QUOTA_KEY, null);
  const day = today();
  if (!q || q.date !== day) {
    return { date: day, used: 0, cap: YT_DAILY_CAP };
  }
  return q;
}

/**
 * Reserve YouTube API units. Returns {ok:false} with a quota message once the
 * daily cap would be exceeded — the UI then shows a "quota exhausted until
 * tomorrow" state instead of firing doomed requests.
 */
export function reserveYtUnits(units: number): { ok: boolean; used: number; cap: number } {
  const q = getYtQuota();
  if (q.used + units > q.cap) {
    return { ok: false, used: q.used, cap: q.cap };
  }
  const next: YtQuotaDay = { ...q, used: q.used + units };
  safeWrite(YT_QUOTA_KEY, next);
  return { ok: true, used: next.used, cap: next.cap };
}

/** For tests / manual resets. */
export function resetYtQuota(): void {
  safeWrite(YT_QUOTA_KEY, { date: today(), used: 0, cap: YT_DAILY_CAP });
}
