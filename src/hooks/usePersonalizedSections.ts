import { useMemo } from 'react';
import { useApp } from '../app/appContext';
import { phonkFamilySlugs } from '../utils/genreHelpers';
import {
  buildPersonalizedSections,
  buildTasteSignals,
  type RecoSection,
} from '../services/recommendationService';

/**
 * Builds the personalised Discover sections for the signed-in user from
 * data the app already fetched (catalogue, favourites, history, profile) —
 * no extra Firestore reads, no listeners, no AI. Guests receive [] so the
 * homepage never shows fake personalisation.
 */
export function usePersonalizedSections(): RecoSection[] {
  const app = useApp();
  const { user, profile, favorites, history, tracks, genres, recoPrefs } = app;

  return useMemo(() => {
    if (!user) return [];

    const favoriteIds = new Set(favorites.map((f) => f.trackId));
    const favoriteTracks = tracks.filter((t) => favoriteIds.has(t.id));

    const signals = buildTasteSignals({
      preferredGenres: profile?.preferredGenres ?? [],
      preferredLanguages: profile?.preferredLanguages ?? [],
      subgenres: recoPrefs.subgenres,
      contentTypes: recoPrefs.contentTypes,
      explicitFavoriteArtists: recoPrefs.favoriteArtists,
      favoriteTracks,
      favoriteRecords: favorites,
      history,
    });

    return buildPersonalizedSections({
      catalog: tracks,
      signals,
      genres,
      phonkSlugs: phonkFamilySlugs(genres),
      limit: 6,
      now: Date.now(),
      seed: new Date().toISOString().slice(0, 10),
    });
  }, [user, profile, favorites, history, tracks, genres, recoPrefs]);
}
