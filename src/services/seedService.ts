/**
 * One-time Starter Catalog Seeder & Live Firestore Read/Write Verification
 *
 * Strictly invoked ONLY by explicit user action (never automatically on mount).
 * Respects Quota Efficiency guidelines and Firestore Security Rules.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ContentType,
  CreatorPermission,
  ModerationStatus,
  PlaybackMode,
  RightsStatus,
  SourceProvider,
  type Artist,
  type Genre,
  type Track,
} from '../types/models';
import { db, testConnection } from './firebase';

const ART_HERO = '/src/assets/images/hero_phonk_xerox_1797757503088.jpg';
const ART_DRIFT = '/src/assets/images/art_drift_phonk_1797757504590.jpg';
const ART_BRAZIL = '/src/assets/images/art_brazilian_phonk_1797757504148.jpg';
const ART_LOFI = '/src/assets/images/art_lofi_midnight_1797757503649.jpg';
const ART_ANIME = '/src/assets/images/art_anime_edit_1797757502868.jpg';

export const STARTER_GENRE_DEFS: Array<{
  slug: string;
  name: string;
  description: string;
  parentGenre: string;
  categoryImage: string;
  isFeatured: boolean;
  sortOrder: number;
}> = [
  { slug: 'phonk', name: 'Phonk', description: 'Flagship underground sound built on dark samples, heavy low-end, and hypnotic rhythm.', parentGenre: '', categoryImage: ART_HERO, isFeatured: true, sortOrder: 1 },
  { slug: 'drift-phonk', name: 'Drift Phonk', description: 'High-tempo cowbell melodies and aggressive distorted bass forged for night drives.', parentGenre: 'phonk', categoryImage: ART_DRIFT, isFeatured: true, sortOrder: 2 },
  { slug: 'brazilian-phonk', name: 'Brazilian Phonk', description: 'Raw baile-influenced percussion fused with clipped sub-bass and relentless bounce.', parentGenre: 'phonk', categoryImage: ART_BRAZIL, isFeatured: true, sortOrder: 3 },
  { slug: 'memphis-phonk', name: 'Memphis Phonk', description: 'Lo-fi tape grit, eerie cassette textures, and classic southern underground cadence.', parentGenre: 'phonk', categoryImage: ART_HERO, isFeatured: true, sortOrder: 4 },
  { slug: 'english-songs', name: 'English Songs', description: 'Vocal and instrumental English releases across contemporary and underground scenes.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 10 },
  { slug: 'hindi-songs', name: 'Hindi Songs', description: 'Independent and mainstream Hindi vocal tracks, remixes, and film compositions.', parentGenre: '', categoryImage: '', isFeatured: true, sortOrder: 11 },
  { slug: 'lo-fi', name: 'Lo-Fi', description: 'Warm tape saturation, late-night beats, and quiet analog atmosphere.', parentGenre: '', categoryImage: ART_LOFI, isFeatured: true, sortOrder: 12 },
  { slug: 'hindi-lo-fi', name: 'Hindi Lo-Fi', description: 'Slowed rain-drenched Hindi melodies layered over dusty lo-fi percussion.', parentGenre: 'lo-fi', categoryImage: ART_LOFI, isFeatured: false, sortOrder: 13 },
  { slug: 'english-lo-fi', name: 'English Lo-Fi', description: 'Muted English vocals and soft nocturnal instrumentals for focus listening.', parentGenre: 'lo-fi', categoryImage: ART_LOFI, isFeatured: false, sortOrder: 14 },
  { slug: 'hip-hop', name: 'Hip-Hop', description: 'Beat-driven lyricism, boom-bap foundations, and modern production.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 15 },
  { slug: 'rap', name: 'Rap', description: 'High-energy vocal flows, trap drums, and underground freestyles.', parentGenre: 'hip-hop', categoryImage: '', isFeatured: false, sortOrder: 16 },
  { slug: 'pop', name: 'Pop', description: 'Hook-focused vocal songwriting across global scenes.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 17 },
  { slug: 'electronic', name: 'Electronic', description: 'Synthesis, modular textures, and club-ready sound design.', parentGenre: '', categoryImage: ART_BRAZIL, isFeatured: false, sortOrder: 18 },
  { slug: 'edm', name: 'EDM', description: 'Festival-scale electronic drops, builds, and dancefloor energy.', parentGenre: 'electronic', categoryImage: '', isFeatured: false, sortOrder: 19 },
  { slug: 'house', name: 'House', description: 'Four-on-the-floor grooves spanning deep, minimal, and garage roots.', parentGenre: 'electronic', categoryImage: '', isFeatured: false, sortOrder: 20 },
  { slug: 'techno', name: 'Techno', description: 'Driving hypnotic percussion and industrial analog pulse.', parentGenre: 'electronic', categoryImage: '', isFeatured: false, sortOrder: 21 },
  { slug: 'instrumental', name: 'Instrumental', description: 'Vocal-free arrangements built around rhythm, melody, and texture.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 22 },
  { slug: 'ambient', name: 'Ambient', description: 'Atmospheric drones, spatial pads, and restorative soundscapes.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 23 },
  { slug: 'classical', name: 'Classical', description: 'Orchestral, chamber, piano, and contemporary classical compositions.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 24 },
  { slug: 'indie', name: 'Indie', description: 'Self-released guitar, synth, and alternative bedroom recordings.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 25 },
  { slug: 'rock', name: 'Rock', description: 'Alt, garage, post-punk, and heavy guitar-driven records.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 26 },
  { slug: 'r-and-b', name: 'R&B', description: 'Soulful vocals, lush chords, and understated groove.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 27 },
  { slug: 'other', name: 'Other', description: 'Cross-genre and experimental music entries awaiting subgenre tagging.', parentGenre: '', categoryImage: '', isFeatured: false, sortOrder: 99 },
];

export async function seedStarterGenresAndCatalog(adminUid: string): Promise<{
  genresWritten: number;
  artistsWritten: number;
  tracksWritten: number;
}> {
  const now = serverTimestamp();

  // Batch 1: Dynamic genres (23 docs)
  const genreBatch = writeBatch(db);
  for (const def of STARTER_GENRE_DEFS) {
    const genre: Genre = {
      id: def.slug,
      name: def.name,
      slug: def.slug,
      description: def.description,
      parentGenre: def.parentGenre,
      categoryImage: def.categoryImage,
      isFeatured: def.isFeatured,
      isActive: true,
      sortOrder: def.sortOrder,
      createdAt: now,
      updatedAt: now,
    };
    genreBatch.set(doc(db, 'genres', def.slug), genre);
  }
  await genreBatch.commit();

  // Batch 2: Starter artists + approved metadata showcase tracks (no fake audio streams)
  const catalogBatch = writeBatch(db);
  const artists: Artist[] = [
    {
      id: 'artist-ar0x-archive',
      name: 'ar0x Archive',
      slug: 'ar0x-archive',
      bio: 'Foundational reference catalog curated for the arph0nx architecture phase.',
      profileImage: ART_HERO,
      primaryGenres: ['phonk', 'drift-phonk'],
      trackIds: ['seed-phonk-001', 'seed-drift-002', 'seed-edit-005'],
      sourceReferences: ['https://github.com/ar0x1/arph0nx'],
      isVerified: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'artist-kuro-tape',
      name: 'Kuro Tape',
      slug: 'kuro-tape',
      bio: 'Sample reference profile for nocturnal lo-fi, Hindi lo-fi, and anime edit indexing.',
      profileImage: ART_LOFI,
      primaryGenres: ['lo-fi', 'hindi-lo-fi'],
      trackIds: ['seed-lofi-004', 'seed-hindi-006'],
      sourceReferences: ['https://github.com/ar0x1/arph0nx'],
      isVerified: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'artist-substack-br',
      name: 'Baile Vector',
      slug: 'baile-vector',
      bio: 'Sample reference profile for Brazilian phonk and distorted club percussion.',
      profileImage: ART_BRAZIL,
      primaryGenres: ['brazilian-phonk', 'electronic'],
      trackIds: ['seed-brazil-003', 'seed-memphis-007'],
      sourceReferences: ['https://github.com/ar0x1/arph0nx'],
      isVerified: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  for (const artist of artists) {
    catalogBatch.set(doc(db, 'artists', artist.id), artist);
  }

  const tracks: Track[] = [
    {
      id: 'seed-phonk-001',
      title: 'Concrete Express (Reference Entry)',
      artistId: 'artist-ar0x-archive',
      artistName: 'ar0x Archive',
      albumId: '',
      artworkUrl: ART_HERO,
      durationSec: 148,
      genres: ['phonk', 'drift-phonk'],
      primaryGenre: 'phonk',
      subgenres: ['drift-phonk'],
      language: 'Instrumental',
      tags: ['phonk', 'reference', 'monochrome', 'night'],
      contentType: ContentType.AUDIO_TRACK,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-001',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry (no external stream attached)',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.99,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-drift-002',
      title: 'Tire Smoke Overdrive (Reference Entry)',
      artistId: 'artist-ar0x-archive',
      artistName: 'ar0x Archive',
      albumId: '',
      artworkUrl: ART_DRIFT,
      durationSec: 132,
      genres: ['drift-phonk', 'phonk'],
      primaryGenre: 'drift-phonk',
      subgenres: ['phonk'],
      language: 'Instrumental',
      tags: ['drift', 'cowbell', 'automotive'],
      contentType: ContentType.AUTOMOTIVE_DRIFT_EDIT,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-002',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry (automotive music edit)',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.96,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-brazil-003',
      title: 'Subwoofer Grid 09 (Reference Entry)',
      artistId: 'artist-substack-br',
      artistName: 'Baile Vector',
      albumId: '',
      artworkUrl: ART_BRAZIL,
      durationSec: 118,
      genres: ['brazilian-phonk', 'phonk', 'electronic'],
      primaryGenre: 'brazilian-phonk',
      subgenres: ['electronic'],
      language: 'Portuguese',
      tags: ['brazilian', 'bass', 'club'],
      contentType: ContentType.AUDIO_TRACK,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-003',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.95,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-lofi-004',
      title: 'Rain On Cassette (Reference Entry)',
      artistId: 'artist-kuro-tape',
      artistName: 'Kuro Tape',
      albumId: '',
      artworkUrl: ART_LOFI,
      durationSec: 196,
      genres: ['lo-fi', 'english-lo-fi', 'instrumental'],
      primaryGenre: 'lo-fi',
      subgenres: ['english-lo-fi'],
      language: 'English',
      tags: ['lofi', 'midnight', 'cassette'],
      contentType: ContentType.AUDIO_TRACK,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-004',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.97,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-edit-005',
      title: 'Viaduct Signal (Anime Edit Reference)',
      artistId: 'artist-ar0x-archive',
      artistName: 'ar0x Archive',
      albumId: '',
      artworkUrl: ART_ANIME,
      durationSec: 64,
      genres: ['phonk', 'electronic'],
      primaryGenre: 'phonk',
      subgenres: ['electronic'],
      language: 'Japanese',
      tags: ['anime-edit', 'xerox', 'cinematic'],
      contentType: ContentType.ANIME_EDIT,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-005',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry (anime edit)',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.92,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-hindi-006',
      title: 'Barsaat Echoes (Hindi Lo-Fi Reference)',
      artistId: 'artist-kuro-tape',
      artistName: 'Kuro Tape',
      albumId: '',
      artworkUrl: ART_LOFI,
      durationSec: 214,
      genres: ['hindi-lo-fi', 'hindi-songs', 'lo-fi'],
      primaryGenre: 'hindi-lo-fi',
      subgenres: ['hindi-songs'],
      language: 'Hindi',
      tags: ['hindi', 'lofi', 'slowed'],
      contentType: ContentType.MUSIC_VISUALIZER,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-006',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.94,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
    {
      id: 'seed-memphis-007',
      title: 'Static Tape 1995 (Memphis Phonk Reference)',
      artistId: 'artist-substack-br',
      artistName: 'Baile Vector',
      albumId: '',
      artworkUrl: ART_HERO,
      durationSec: 162,
      genres: ['memphis-phonk', 'phonk', 'hip-hop'],
      primaryGenre: 'memphis-phonk',
      subgenres: ['hip-hop'],
      language: 'English',
      tags: ['memphis', 'tape', 'classic'],
      contentType: ContentType.CINEMATIC_MUSIC_EDIT,
      sourceProvider: SourceProvider.ARPH0NX_ARCHIVE,
      externalProviderId: 'arph0nx-ref-007',
      originalSourceUrl: 'https://github.com/ar0x1/arph0nx',
      attribution: 'arph0nx schema reference entry',
      playbackMode: PlaybackMode.UNAVAILABLE,
      playbackReference: '',
      rightsStatus: RightsStatus.AUTHORIZED,
      creatorPermission: CreatorPermission.GRANTED,
      isMusicRelated: true,
      moderationStatus: ModerationStatus.APPROVED,
      aiConfidence: 0.95,
      submittedBy: adminUid,
      createdAt: now,
      updatedAt: now,
      discoveredAt: now,
      lastVerifiedAt: now,
    },
  ];
  for (const track of tracks) {
    catalogBatch.set(doc(db, 'tracks', track.id), track);
  }
  await catalogBatch.commit();

  return {
    genresWritten: STARTER_GENRE_DEFS.length,
    artistsWritten: artists.length,
    tracksWritten: tracks.length,
  };
}

export interface DiagnosticReport {
  connectionOk: boolean;
  publicReadOk: boolean;
  genresCount: number;
  tracksCount: number;
  writeRoundTripOk: boolean | null;
  error?: string;
}

/**
 * Runs an actual Firestore read/write verification check.
 * Cleans up the synthetic favorite document immediately after reading it back.
 */
export async function runFirestoreVerification(
  userId?: string,
  emailVerified?: boolean
): Promise<DiagnosticReport> {
  const conn = await testConnection();
  if (!conn.connected) {
    return {
      connectionOk: false,
      publicReadOk: false,
      genresCount: 0,
      tracksCount: 0,
      writeRoundTripOk: null,
      error: conn.error,
    };
  }

  try {
    const [genresSnap, tracksSnap] = await Promise.all([
      getDocs(query(collection(db, 'genres'), where('isActive', '==', true), limit(50))),
      getDocs(
        query(
          collection(db, 'tracks'),
          where('moderationStatus', '==', ModerationStatus.APPROVED),
          where('isMusicRelated', '==', true),
          limit(50)
        )
      ),
    ]);

    let writeRoundTripOk: boolean | null = null;
    if (userId && emailVerified) {
      const testDocId = 'diag-rw-check';
      const ref = doc(db, 'users', userId, 'favorites', testDocId);
      await setDoc(ref, {
        id: testDocId,
        userId,
        trackId: testDocId,
        title: 'Firestore RW Check',
        createdAt: serverTimestamp(),
      });
      const readBack = await getDoc(ref);
      writeRoundTripOk = readBack.exists();
      await deleteDoc(ref);
    }

    return {
      connectionOk: true,
      publicReadOk: true,
      genresCount: genresSnap.size,
      tracksCount: tracksSnap.size,
      writeRoundTripOk,
    };
  } catch (error) {
    return {
      connectionOk: true,
      publicReadOk: false,
      genresCount: 0,
      tracksCount: 0,
      writeRoundTripOk: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
