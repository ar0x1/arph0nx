/**
 * Device-level discovery preferences (Milestone 5).
 *
 * Firestore account preferences (rules-allowlisted) stay in userService:
 *   preferredGenres, preferredLanguages.
 * The extended preference set — favourite subgenres, preferred content
 * types, favourite artists, and the onboarding flag — is NON-SENSITIVE and
 * stored per-device in localStorage (zero Firestore cost, no schema or
 * rules changes). See USER_PREFERENCES.md.
 */

import type { ContentType } from '../types/models';

export const RECO_PREFS_KEY = 'arph0nx.recoPrefs';

export const RECO_PREFS_LIMITS = {
  subgenres: 20,
  contentTypes: 7,
  favoriteArtists: 30,
  artistNameMax: 64,
} as const;

export interface DeviceRecoPrefs {
  subgenres: string[];
  contentTypes: ContentType[];
  favoriteArtists: string[];
  /** True once onboarding was completed OR skipped (never forces browsing). */
  onboarded: boolean;
}

export const DEFAULT_RECO_PREFS: DeviceRecoPrefs = {
  subgenres: [],
  contentTypes: [],
  favoriteArtists: [],
  onboarded: false,
};

const VALID_CONTENT_TYPES = new Set<string>([
  'audio_track',
  'official_music_video',
  'music_visualizer',
  'music_edit',
  'anime_edit',
  'automotive_drift_edit',
  'cinematic_music_edit',
]);

function cleanStrings(raw: unknown, cap: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const clean = v.trim().slice(0, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= cap) break;
  }
  return out;
}

/** Pure sanitizer — any stored/raw shape becomes a valid prefs object. */
export function sanitizeRecoPrefs(raw: unknown): DeviceRecoPrefs {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    subgenres: cleanStrings(obj.subgenres, RECO_PREFS_LIMITS.subgenres, 64),
    contentTypes: cleanStrings(
      obj.contentTypes,
      RECO_PREFS_LIMITS.contentTypes,
      64
    ).filter((v) => VALID_CONTENT_TYPES.has(v)) as ContentType[],
    favoriteArtists: cleanStrings(
      obj.favoriteArtists,
      RECO_PREFS_LIMITS.favoriteArtists,
      RECO_PREFS_LIMITS.artistNameMax
    ),
    onboarded: obj.onboarded === true,
  };
}

/** Read + sanitize from localStorage (never throws). */
export function loadRecoPrefs(): DeviceRecoPrefs {
  try {
    const raw = window.localStorage.getItem(RECO_PREFS_KEY);
    if (!raw) return { ...DEFAULT_RECO_PREFS };
    return sanitizeRecoPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_RECO_PREFS };
  }
}

/** Merge, sanitize, persist, and return the resulting prefs. */
export function saveRecoPrefs(patch: Partial<DeviceRecoPrefs>): DeviceRecoPrefs {
  const next = sanitizeRecoPrefs({ ...loadRecoPrefs(), ...patch });
  try {
    window.localStorage.setItem(RECO_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Private-mode storage — non-blocking; in-memory value still returns.
  }
  return next;
}
