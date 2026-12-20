/**
 * Deterministic, rule-based content screening for provider discovery results.
 *
 * ZERO AI / MACHINE LEARNING — plain string rules over provider metadata only.
 *
 * Honesty invariant: keyword rules can catch *obvious* non-music uploads, but
 * they can never reliably verify what a video actually contains. Every verdict
 * is therefore only a pre-screen:
 *   - 'reject'    → obvious non-music, hidden from discovery UI entirely.
 *   - 'uncertain' → shown with a "needs review" flag; importable only into the
 *                   pending moderation queue (never auto-approved).
 *   - 'pass'      → strong music signals (still imported as pending; a human
 *                   administrator approves).
 *
 * Non-Phonk, non-English, and instrumental music must never be rejected merely
 * for being unfamiliar — rules only match explicit non-music signals.
 */

export type ContentVerdict = 'reject' | 'uncertain' | 'pass';

export interface ContentJudgeInput {
  title: string;
  description?: string;
  channel?: string;
  /** Provider genre string (Audius `genre`, YouTube categoryId, …). */
  providerGenre?: string;
  /** Provider tags / query context. */
  tags?: string[];
  /** YouTube video category id ('10' = Music). */
  youtubeCategoryId?: string;
}

export interface ContentJudgeResult {
  verdict: ContentVerdict;
  reasons: string[];
}

/** Obvious non-music signals — matched against title + channel (+ description head). */
const NON_MUSIC_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\b(gameplay|walkthrough|lets play|let's play|playthrough|gaming highlight)\b/i, label: 'gaming video' },
  { re: /\b(vlog|daily vlog|q&a|q and a)\b/i, label: 'vlog' },
  { re: /\b(tutorial|how to (make|build|fix)|course|lesson \d|walkthrough guide)\b/i, label: 'tutorial' },
  { re: /\b(podcast|episode \d+|full (episode|interview)|news (report|brief|update))\b/i, label: 'podcast / news' },
  { re: /\b(unboxing|haul|tech review|car review|movie review|trailer breakdown)\b/i, label: 'review / haul' },
  { re: /\b(highlights?|full match|football|soccer match|cricket|nba|wwe)\b/i, label: 'sports content' },
  { re: /\b(recipe|cooking|food challenge|coding|programming|devlog)\b/i, label: 'non-music topic' },
  { re: /\b(minecraft|fortnite|valorant|gta|roblox)\b/i, label: 'gaming title' },
];

/** Strong music signals. */
const MUSIC_PATTERNS: RegExp[] = [
  /\b(official (audio|music video|video|visualizer|lyric video|single|track)\b)/i,
  /\b(music video|lyrics?|audio|instrumental|beat|remix|edit|mix|song|track|single|ep|album|prod\.?|produced by)\b/i,
  /\b(phonk|lo-?fi|lofi|hip-?hop|rap|trap|edm|techno|house|drift|bass|synth|piano|guitar|orchestral)\b/i,
  /\b(visuali[sz]er|slowed|reverb|nightcore|sped up|extended|compilation|playlist)\b/i,
  /\b(hindi|urdu|punjabi|tamil|telugu|bollywood|indie|rock|metal|jazz|classical|r&b|soul|reggae|k-pop|j-pop)\b/i,
];

/** Tags that mark content as music even without title signals. */
const MUSIC_TAGS = new Set([
  'music',
  'song',
  'audio',
  'instrumental',
  'beat',
  'remix',
  'phonk',
  'lofi',
  'lo-fi',
  'hip-hop',
  'rap',
  'electronic',
  'edm',
  'edit',
  'soundtrack',
]);

/**
 * Judge a discovery item. Pure function — unit tested in scripts/providerTests.ts.
 */
export function judgeContent(input: ContentJudgeInput): ContentJudgeResult {
  const reasons: string[] = [];
  const title = input.title ?? '';
  const channel = input.channel ?? '';
  const description = (input.description ?? '').slice(0, 400);
  const haystack = `${title}\n${channel}\n${description}`;

  // Only an *official music marker* in the title can outweigh a non-music
  // verdict (e.g. an official audio upload that mentions a game in the
  // description). Casual keywords like "mix" never do.
  const OFFICIAL_TITLE_PATTERNS: RegExp[] = [
    /\bofficial (audio|music video|video|lyric video|visualizer|single|track)\b/i,
    /\b(music video|lyric video)\b/i,
  ];

  // 1) Explicit non-music verdicts.
  for (const { re, label } of NON_MUSIC_PATTERNS) {
    if (re.test(haystack)) {
      const titleStrongMusic = OFFICIAL_TITLE_PATTERNS.some((m) => m.test(title));
      if (!titleStrongMusic) {
        return { verdict: 'reject', reasons: [`matched non-music rule: ${label}`] };
      }
      reasons.push(`non-music signal present but title carries an official music marker (${label})`);
    }
  }

  // 2) YouTube music category is a strong pass signal.
  if (input.youtubeCategoryId === '10') {
    return { verdict: 'pass', reasons: ['youtube music category (10)'] };
  }

  // 3) Audius-style provider genre: any declared genre on a music platform passes.
  if (input.providerGenre && input.providerGenre.trim().length > 0) {
    return { verdict: 'pass', reasons: [`provider genre: ${input.providerGenre}`] };
  }

  // 4) Title/description/tag music signals.
  if (MUSIC_PATTERNS.some((re) => re.test(title))) {
    return { verdict: 'pass', reasons: ['music signal in title'] };
  }

  const tagList = (input.tags ?? []).map((t) => t.toLowerCase().trim());
  if (tagList.some((t) => MUSIC_TAGS.has(t))) {
    return { verdict: 'pass', reasons: ['music tag present'] };
  }

  if (MUSIC_PATTERNS.some((re) => re.test(description)) || tagList.length > 0) {
    return { verdict: 'uncertain', reasons: ['weak music signals — needs human review'] };
  }

  return { verdict: 'uncertain', reasons: ['no decisive signals — needs human review'] };
}

/** Convenience: should this item appear in discovery UI at all? */
export function isDiscoverable(result: ContentJudgeResult): boolean {
  return result.verdict !== 'reject';
}
