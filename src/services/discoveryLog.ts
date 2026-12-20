/**
 * Discovery activity log (Milestone 3, zero-cost).
 *
 * Stored in localStorage as a bounded ring buffer — discovery runs entirely
 * in the browser, so a browser-local log is the honest scope. This deliberately
 * adds NO Firestore collection (no schema/rules/index changes).
 */

const LOG_KEY = 'arph0nx.discoveryLog';
const MAX_ENTRIES = 50;

export type DiscoveryLogMode = 'search' | 'latest' | 'trending';

export interface DiscoveryLogEntry {
  at: string; // ISO
  mode: DiscoveryLogMode;
  text: string;
  genreSlug: string;
  language: string;
  contentType: string;
  providers: string[];
  resultCount: number;
  okProviders: number;
  failedProviders: number;
  durationMs: number;
  error?: string;
}

function read(): DiscoveryLogEntry[] {
  try {
    const raw = window.localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DiscoveryLogEntry[]) : [];
  } catch {
    return [];
  }
}

function write(entries: DiscoveryLogEntry[]): void {
  try {
    window.localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // Non-blocking (private mode / quota).
  }
}

export function appendDiscoveryLog(entry: Omit<DiscoveryLogEntry, 'at'>): DiscoveryLogEntry {
  const full: DiscoveryLogEntry = { ...entry, at: new Date().toISOString() };
  write([full, ...read()]);
  return full;
}

export function listDiscoveryLog(limit = 20): DiscoveryLogEntry[] {
  return read().slice(0, Math.max(1, Math.min(limit, MAX_ENTRIES)));
}

export function clearDiscoveryLog(): void {
  try {
    window.localStorage.removeItem(LOG_KEY);
  } catch {
    // ignore
  }
}
