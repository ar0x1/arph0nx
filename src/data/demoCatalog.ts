/**
 * LOCAL DEMO CATALOGUE — clearly labelled, non-real content.
 *
 * Used ONLY when the live Firestore catalogue is empty (or the user forces it
 * from Settings), so the interface can be developed and previewed honestly.
 * These entries are never written to Firestore, never presented as real
 * releases, and every surface renders a DEMO badge for them.
 *
 * - Playback: a subset uses a locally generated, project-owned audio loop
 *   (scripts/generate_demo_audio.py) as authorized native audio.
 * - The rest are metadata-only (playbackMode: unavailable) — no stream URLs
 *   are ever invented.
 */

import demoLoopUrl from '../assets/audio/demo_loop.wav';
import artHero from '../assets/images/hero_phonk_xerox_1797757503088.jpg';
import artAnime from '../assets/images/art_anime_edit_1797757502868.jpg';
import artBrazil from '../assets/images/art_brazilian_phonk_1797757504148.jpg';
import artDrift from '../assets/images/art_drift_phonk_1797757504590.jpg';
import artLofi from '../assets/images/art_lofi_midnight_1797757503649.jpg';
import artMemphis from '../assets/images/art_memphis_phonk.jpg';
import artHipHop from '../assets/images/art_hip_hop.jpg';
import artElectronic from '../assets/images/art_electronic.jpg';
import artHindi from '../assets/images/art_hindi_lofi.jpg';
import artCinematic from '../assets/images/art_cinematic.jpg';
import artInstrumental from '../assets/images/art_instrumental.jpg';
import artEnglish from '../assets/images/art_english_songs.jpg';
import {
  ContentType,
  CreatorPermission,
  ModerationStatus,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type Track,
} from '../types/models';

const DEMO_ART = [
  artHero,
  artDrift,
  artBrazil,
  artLofi,
  artAnime,
  artMemphis,
  artHipHop,
  artElectronic,
  artHindi,
  artCinematic,
  artInstrumental,
  artEnglish,
];

const DEMO_STAMP = '2026-01-01T00:00:00.000Z';
const DEMO_LOOP_SECONDS = 15;

interface DemoSeed {
  title: string;
  artist: string;
  genres: string[];
  primaryGenre: string;
  subgenres?: string[];
  language: string;
  tags: string[];
  contentType: ContentType;
  native?: boolean;
}

const SEEDS: DemoSeed[] = [
  {
    title: 'Midnight Overpass',
    artist: 'AR0X ARCHIVE',
    genres: ['phonk', 'drift-phonk'],
    primaryGenre: 'drift-phonk',
    subgenres: ['drift'],
    language: 'English',
    tags: ['demo', 'phonk', 'drift', 'night-drive'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Redline Cowbell',
    artist: 'Xerox Dreams',
    genres: ['phonk', 'drift-phonk'],
    primaryGenre: 'drift-phonk',
    language: 'English',
    tags: ['demo', 'phonk', 'cowbell'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Baile Chrome',
    artist: 'Fita Preta',
    genres: ['phonk', 'brazilian-phonk'],
    primaryGenre: 'brazilian-phonk',
    subgenres: ['baile'],
    language: 'Portuguese',
    tags: ['demo', 'phonk', 'brazil', 'baile'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Memphis Tape 93',
    artist: 'Static Cassette',
    genres: ['phonk', 'memphis-phonk'],
    primaryGenre: 'memphis-phonk',
    language: 'English',
    tags: ['demo', 'phonk', 'memphis', 'tape'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Threshold Ritual',
    artist: 'AR0X ARCHIVE',
    genres: ['phonk'],
    primaryGenre: 'phonk',
    language: 'English',
    tags: ['demo', 'phonk', 'dark'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Phonk Edit: Grainfall',
    artist: 'Cut Room 04',
    genres: ['phonk'],
    primaryGenre: 'phonk',
    language: 'Instrumental',
    tags: ['demo', 'phonk', 'edit'],
    contentType: ContentType.MUSIC_EDIT,
    native: true,
  },
  {
    title: 'Static Booth',
    artist: 'Marginal Notes',
    genres: ['english-songs'],
    primaryGenre: 'english-songs',
    language: 'English',
    tags: ['demo', 'english', 'vocal'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Paper Radio',
    artist: 'Low Ceiling',
    genres: ['english-songs', 'lo-fi'],
    primaryGenre: 'english-songs',
    language: 'English',
    tags: ['demo', 'english', 'lo-fi'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Baarish Notebook',
    artist: 'Mehfil Tapes',
    genres: ['hindi-songs'],
    primaryGenre: 'hindi-songs',
    language: 'Hindi',
    tags: ['demo', 'hindi', 'vocal'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Chai At 2AM',
    artist: 'Dhun Collective',
    genres: ['lo-fi', 'hindi-lo-fi'],
    primaryGenre: 'lo-fi',
    subgenres: ['hindi-lo-fi'],
    language: 'Hindi',
    tags: ['demo', 'lo-fi', 'rain'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Dusty Casio',
    artist: 'Low Ceiling',
    genres: ['lo-fi', 'english-lo-fi'],
    primaryGenre: 'lo-fi',
    language: 'English',
    tags: ['demo', 'lo-fi', 'study'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Third Rail Cypher',
    artist: 'Platform Nine',
    genres: ['hip-hop', 'rap'],
    primaryGenre: 'hip-hop',
    language: 'English',
    tags: ['demo', 'hip-hop', 'rap'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Boombox Threshold',
    artist: 'Cut Room 04',
    genres: ['hip-hop'],
    primaryGenre: 'hip-hop',
    language: 'English',
    tags: ['demo', 'hip-hop', 'boom-bap'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Modular Dust',
    artist: 'Voltage Ghost',
    genres: ['electronic', 'techno'],
    primaryGenre: 'electronic',
    language: 'Instrumental',
    tags: ['demo', 'electronic', 'modular'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Glass Piano Study',
    artist: 'Marginal Notes',
    genres: ['instrumental', 'classical'],
    primaryGenre: 'instrumental',
    language: 'Instrumental',
    tags: ['demo', 'instrumental', 'piano'],
    contentType: ContentType.AUDIO_TRACK,
    native: true,
  },
  {
    title: 'Strings In Fog',
    artist: 'Dhun Collective',
    genres: ['instrumental', 'ambient'],
    primaryGenre: 'instrumental',
    language: 'Instrumental',
    tags: ['demo', 'instrumental', 'ambient'],
    contentType: ContentType.AUDIO_TRACK,
  },
  {
    title: 'Anime Edit: Viaduct Ghost',
    artist: 'Cut Room 04',
    genres: ['phonk'],
    primaryGenre: 'phonk',
    language: 'Instrumental',
    tags: ['demo', 'edit', 'anime'],
    contentType: ContentType.ANIME_EDIT,
    native: true,
  },
  {
    title: 'Automotive Edit: Tyre Smoke',
    artist: 'Redline Cut',
    genres: ['drift-phonk'],
    primaryGenre: 'drift-phonk',
    language: 'Instrumental',
    tags: ['demo', 'edit', 'drift', 'automotive'],
    contentType: ContentType.AUTOMOTIVE_DRIFT_EDIT,
  },
  {
    title: 'Cinematic Edit: Last Train',
    artist: 'Reel Static',
    genres: ['cinematic'],
    primaryGenre: 'other',
    language: 'Instrumental',
    tags: ['demo', 'edit', 'cinematic'],
    contentType: ContentType.CINEMATIC_MUSIC_EDIT,
  },
  {
    title: 'Aesthetic Edit: Paper Moon',
    artist: 'Xerox Dreams',
    genres: ['lo-fi'],
    primaryGenre: 'lo-fi',
    language: 'Instrumental',
    tags: ['demo', 'edit', 'aesthetic'],
    contentType: ContentType.MUSIC_EDIT,
    native: true,
  },
];

function buildDemoTrack(seed: DemoSeed, index: number): Track {
  const id = `demo-${String(index + 1).padStart(3, '0')}`;
  const native = Boolean(seed.native);
  const artwork = DEMO_ART[index % DEMO_ART.length];
  return {
    id,
    title: seed.title,
    artistId: `demo-artist-${seed.artist.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    artistName: seed.artist,
    albumId: '',
    artworkUrl: artwork,
    durationSec: native ? DEMO_LOOP_SECONDS : undefined,
    genres: seed.genres,
    primaryGenre: seed.primaryGenre,
    subgenres: seed.subgenres ?? [],
    language: seed.language,
    tags: seed.tags,
    contentType: seed.contentType,
    sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
    externalProviderId: id,
    originalSourceUrl: '',
    attribution: 'Local demo entry — arph0nx interface preview',
    playbackMode: native ? PlaybackMode.NATIVE_AUDIO : PlaybackMode.UNAVAILABLE,
    playbackReference: native ? demoLoopUrl : '',
    rightsStatus: native ? RightsStatus.LICENSED : RightsStatus.UNVERIFIED,
    creatorPermission: native ? CreatorPermission.GRANTED : CreatorPermission.UNKNOWN,
    isMusicRelated: true,
    moderationStatus: ModerationStatus.APPROVED,
    aiConfidence: 0,
    submittedBy: 'local-demo',
    createdAt: DEMO_STAMP,
    updatedAt: DEMO_STAMP,
    discoveredAt: DEMO_STAMP,
    lastVerifiedAt: DEMO_STAMP,
  };
}

export const DEMO_TRACKS: Track[] = SEEDS.map(buildDemoTrack);

export const DEMO_TRACK_IDS: Set<string> = new Set(DEMO_TRACKS.map((t) => t.id));

export function isDemoTrack(track: Track): boolean {
  return DEMO_TRACK_IDS.has(track.id);
}

export interface DemoQuery {
  genreSlug?: string;
  contentType?: ContentType;
  limit?: number;
}

export function demoTracksFor(query: DemoQuery = {}): Track[] {
  let items = DEMO_TRACKS;
  if (query.genreSlug) {
    const slug = query.genreSlug;
    items = items.filter((t) => t.primaryGenre === slug || t.genres.includes(slug));
  }
  if (query.contentType) {
    const ct = query.contentType;
    items = items.filter((t) => t.contentType === ct);
  }
  return items.slice(0, query.limit ?? items.length);
}
