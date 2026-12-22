/**
 * Defensive validation helpers synchronized verbatim with
 * /firebase-blueprint.json and /firestore.rules constraints.
 */

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const SLUG_REGEX = /^[a-z0-9-]+$/;
export const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const LIMITS = {
  ID_MAX: 128,
  SLUG_MAX: 64,
  DISPLAY_NAME_MAX: 80,
  TRACK_TITLE_MAX: 200,
  ARTIST_NAME_MAX: 120,
  GENRE_NAME_MAX: 80,
  DESCRIPTION_MAX: 600,
  PLAYLIST_TITLE_MAX: 120,
  PLAYLIST_DESC_MAX: 500,
  PLAYLIST_TRACKS_MAX: 100,
  URL_MAX: 500,
  TAGS_MAX: 15,
  GENRES_MAX: 8,
  PREFERRED_GENRES_MAX: 20,
  PREFERRED_LANGUAGES_MAX: 10,
} as const;

export function assertValidId(id: string, fieldName = 'id'): string {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > LIMITS.ID_MAX || !ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid ${fieldName}: must match ^[a-zA-Z0-9_-]+$ (1-${LIMITS.ID_MAX} chars).`);
  }
  return trimmed;
}

export function assertValidSlug(slug: string, fieldName = 'slug'): string {
  const normalized = slug.trim().toLowerCase();
  if (!normalized || normalized.length > LIMITS.SLUG_MAX || !SLUG_REGEX.test(normalized)) {
    throw new Error(`Invalid ${fieldName}: must match ^[a-z0-9-]+$ (1-${LIMITS.SLUG_MAX} chars).`);
  }
  return normalized;
}

export function toSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.SLUG_MAX);
}

export function sanitizeString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function sanitizeHttpsUrl(value: string, required = false): string {
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) {
      throw new Error('A valid https:// URL is required.');
    }
    return '';
  }
  if (trimmed.length > LIMITS.URL_MAX) {
    throw new Error(`URL exceeds maximum length of ${LIMITS.URL_MAX} characters.`);
  }
  if (trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  if (!trimmed.startsWith('https://')) {
    throw new Error('URL must begin with https://.');
  }
  return trimmed;
}

export function sanitizeStringArray(values: string[], maxItems: number, maxLen = 64): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    const clean = item.trim().slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= maxItems) break;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Milestone 6 — admin moderation / audit field sanitizers
// ---------------------------------------------------------------------------

/** Reason text for reject/flag actions (required by admin policy). */
export function sanitizeReason(value: unknown, maxLen = 500): string {
  return sanitizeString(typeof value === 'string' ? value : '', maxLen);
}

/** Admin-documented report resolution text. */
export function sanitizeResolution(value: unknown, maxLen = 500): string {
  return sanitizeString(typeof value === 'string' ? value : '', maxLen);
}

/** Audit-log optional context fields (reason + previous→new values). */
export function sanitizeAuditOptional(value: unknown, maxLen = 500): string {
  return sanitizeString(typeof value === 'string' ? value : '', maxLen);
}
