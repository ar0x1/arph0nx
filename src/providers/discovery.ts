/**
 * Discovery result → local Track-shaped records.
 *
 * Provider results are ephemeral, local-only objects used for display and
 * playback. They are NEVER written to Firestore directly — the admin import
 * flow (trackService.importDiscoveredTrack) mints a real catalogue id and
 * saves a pending document that must be approved under the existing rules.
 *
 * moderationStatus is intentionally 'pending' so the UI can honestly show
 * "not yet in catalogue" for every discovery item.
 */

import {
  ModerationStatus,
  type Track,
} from '../types/models';
import {
  discoveryTrackId,
  isDiscoveryTrackId,
  type ProviderTrackCandidate,
} from './providerInterfaces';

function slugifyArtist(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return slug || 'unknown';
}

function boundedGenres(genres: string[]): string[] {
  const out: string[] = [];
  for (const g of genres) {
    const s = g
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 8) break;
  }
  return out.length > 0 ? out : ['other'];
}

function boundedTags(tags: string[], verdict?: string): string[] {
  const out: string[] = ['provider-discovery'];
  if (verdict === 'uncertain') out.push('needs-review');
  for (const t of tags) {
    const s = t.toLowerCase().replace(/\s+/g, '-').slice(0, 32);
    if (s && !out.includes(s) && out.length < 15) out.push(s);
  }
  return out;
}

/** Drop duplicate external ids while preserving first-seen order. */
export function dedupeCandidates(items: ProviderTrackCandidate[]): ProviderTrackCandidate[] {
  const seen = new Set<string>();
  const out: ProviderTrackCandidate[] = [];
  for (const c of items) {
    const key = `${c.sourceProvider}:${c.externalProviderId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** Build the local Track view of a provider candidate. */
export function candidateToTrack(candidate: ProviderTrackCandidate): Track {
  const genres = boundedGenres(candidate.suggestedGenres);
  const now = new Date().toISOString();
  const track: Track = {
    id: discoveryTrackId(candidate.sourceProvider, candidate.externalProviderId),
    title: candidate.title.slice(0, 200),
    artistId: `artist-${slugifyArtist(candidate.artistName)}`.slice(0, 128),
    artistName: candidate.artistName.slice(0, 120),
    albumId: '',
    artworkUrl: candidate.artworkUrl.slice(0, 500),
    genres,
    primaryGenre: genres[0],
    subgenres: [],
    language: (candidate.suggestedLanguage || 'Unknown').slice(0, 32),
    tags: boundedTags(
      // Provider tags are folded in from providerExtra when present.
      typeof candidate.providerExtra?.providerTags === 'string'
        ? candidate.providerExtra.providerTags.split(',')
        : [],
      candidate.contentVerdict
    ),
    contentType: candidate.contentType,
    sourceProvider: candidate.sourceProvider,
    externalProviderId: candidate.externalProviderId.slice(0, 200),
    originalSourceUrl: candidate.originalSourceUrl.slice(0, 500),
    playbackMode: candidate.playbackMode,
    playbackReference: candidate.playbackReference.slice(0, 500),
    rightsStatus: candidate.rightsStatus,
    creatorPermission: candidate.creatorPermission,
    isMusicRelated: true,
    moderationStatus: ModerationStatus.PENDING, // honest: unreviewed until an admin imports it
    aiConfidence: 0,
    submittedBy: 'provider-discovery',
    createdAt: now,
    updatedAt: now,
    discoveredAt: now,
    lastVerifiedAt: now,
  };

  if (candidate.durationSec !== undefined) {
    track.durationSec = candidate.durationSec;
  }
  if (candidate.attribution) {
    track.attribution = candidate.attribution.slice(0, 300);
  }
  return track;
}

export { isDiscoveryTrackId };
