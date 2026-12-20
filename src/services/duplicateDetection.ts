/**
 * Duplicate detection for catalogue imports (Milestone 3).
 *
 * Three independent signals — never auto-merging across providers:
 *  1. Exact provider identity: (sourceProvider, externalProviderId) — enforced
 *     server-side via the Firestore composite index + findDuplicateTrack().
 *  2. Normalized recording identity: title + artist normalized (deterministic
 *     string normalization — no ML). Used to *flag* possible duplicates for
 *     human confirmation.
 *  3. Cross-provider identity: same normalized identity on two providers is
 *     NEVER merged automatically — different uploads may be different
 *     recordings (remixes, re-uploads, live versions). The UI shows a
 *     "possible cross-provider duplicate" flag and keeps both, preserving each
 *     provider's own source reference.
 *
 * All functions here are pure — unit tested in scripts/providerTests.ts.
 */

import type { Track } from '../types/models';

/**
 * Conservative identity normalization: lowercase, strip diacritics and
 * punctuation, collapse whitespace, drop common upload-suffix tokens
 * (official audio / lyric video / etc.). Does NOT remove genre words or
 * numbers — those distinguish recordings.
 */
export function normalizeIdentity(title: string, artist: string): string {
  const suffixTokens = new Set([
    'official',
    'audio',
    'video',
    'lyrics',
    'lyric',
    'visualizer',
    'hq',
    'hd',
    'remastered',
    'explicit',
    'clean',
  ]);
  const raw = `${title} ${artist}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !suffixTokens.has(w));
  return raw.join(' ').trim();
}

export function identitiesMatch(
  aTitle: string,
  aArtist: string,
  bTitle: string,
  bArtist: string
): boolean {
  const na = normalizeIdentity(aTitle, aArtist);
  const nb = normalizeIdentity(bTitle, bArtist);
  return na.length > 0 && na === nb;
}

/** A possible duplicate found against the loaded catalogue. */
export interface IdentityMatch {
  trackId: string;
  title: string;
  artistName: string;
  sourceProvider: string;
  externalProviderId: string;
}

/** Exact normalized-identity matches inside a catalogue page. */
export function findIdentityMatches(
  title: string,
  artistName: string,
  catalogue: Track[],
  excludeTrackId?: string
): IdentityMatch[] {
  const identity = normalizeIdentity(title, artistName);
  if (!identity) return [];
  return catalogue
    .filter(
      (t) =>
        t.id !== excludeTrackId &&
        !t.id.startsWith('demo-') &&
        normalizeIdentity(t.title, t.artistName) === identity
    )
    .map((t) => ({
      trackId: t.id,
      title: t.title,
      artistName: t.artistName,
      sourceProvider: t.sourceProvider,
      externalProviderId: t.externalProviderId,
    }));
}

export interface DuplicateGroup {
  identity: string;
  title: string;
  artistName: string;
  tracks: Array<{ trackId: string; sourceProvider: string; externalProviderId: string }>;
  /** true → same identity exists under more than one provider id or doc. */
  crossProvider: boolean;
}

/**
 * Scan a loaded catalogue page for exact identity duplicates (admin
 * catalogue tool). Bounded to the provided array — never a full-collection
 * scan; exact (provider, id) duplicates are additionally guarded by Firestore.
 */
export function scanCatalogueDuplicates(catalogue: Track[]): DuplicateGroup[] {
  const byIdentity = new Map<string, Track[]>();
  for (const t of catalogue) {
    if (t.id.startsWith('demo-') || t.id.startsWith('aud-') || t.id.startsWith('yt-')) continue;
    const key = normalizeIdentity(t.title, t.artistName);
    if (!key) continue;
    const list = byIdentity.get(key);
    if (list) list.push(t);
    else byIdentity.set(key, [t]);
  }

  const groups: DuplicateGroup[] = [];
  for (const [identity, tracks] of byIdentity) {
    if (tracks.length < 2) continue;
    const providerKeys = new Set(tracks.map((t) => `${t.sourceProvider}:${t.externalProviderId}`));
    groups.push({
      identity,
      title: tracks[0].title,
      artistName: tracks[0].artistName,
      tracks: tracks.map((t) => ({
        trackId: t.id,
        sourceProvider: t.sourceProvider,
        externalProviderId: t.externalProviderId,
      })),
      crossProvider: providerKeys.size > 1,
    });
  }
  return groups.sort((a, b) => b.tracks.length - a.tracks.length);
}

/**
 * Flag discovery items whose identity matches the catalogue or each other.
 * Items are never removed or merged — flags only (human confirms).
 */
export function flagDiscoveryDuplicates(
  items: Array<{ title: string; artistName: string }>,
  catalogue: Track[]
): { catalogueMatches: Map<number, IdentityMatch[]>; crossProviderIds: Set<number> } {
  const catalogueMatches = new Map<number, IdentityMatch[]>();
  const byIdentity = new Map<string, number[]>();

  items.forEach((item, index) => {
    const identity = normalizeIdentity(item.title, item.artistName);
    if (!identity) return;

    const matches = findIdentityMatches(item.title, item.artistName, catalogue);
    if (matches.length > 0) catalogueMatches.set(index, matches);

    const list = byIdentity.get(identity);
    if (list) list.push(index);
    else byIdentity.set(identity, [index]);
  });

  const crossProviderIds = new Set<number>();
  for (const indices of byIdentity.values()) {
    if (indices.length > 1) {
      for (const i of indices) crossProviderIds.add(i);
    }
  }

  return { catalogueMatches, crossProviderIds };
}

/** Stable provider source reference string (artist.sourceReferences entries). */
export function sourceReferenceFor(provider: string, externalId: string): string {
  return `${provider}:${externalId}`.slice(0, 300);
}
