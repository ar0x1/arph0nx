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
  /**
   * Content-type / language context from the discovery query. These never
   * rescue an item from a deny rule and never flip `uncertain` to `pass` —
   * they are recorded as supporting context only (uncertain items always
   * remain pending for human review).
   */
  contentType?: string;
  language?: string;
}

/**
 * Configurable, deterministic allow/deny rules (admin-editable, stored in
 * localStorage — never server-side, never ML). Deny always wins over allow.
 * Patterns are plain JS regular expression sources, validated on save.
 */
export interface ContentRuleConfig {
  denyPatterns: Array<{ pattern: string; label: string }>;
  allowPatterns: Array<{ pattern: string; label: string }>;
}

export const DEFAULT_CONTENT_RULE_CONFIG: ContentRuleConfig = {
  denyPatterns: [
    { pattern: '\\b(gameplay|walkthrough|lets play|let\'s play|playthrough|gaming highlight)\\b', label: 'gaming video' },
    { pattern: '\\b(vlog|daily vlog|q&a|q and a)\\b', label: 'vlog' },
    { pattern: '\\b(tutorial|how to (make|build|fix)|course|lesson \\d|walkthrough guide)\\b', label: 'tutorial' },
    { pattern: '\\b(podcast|episode \\d+|full (episode|interview)|news (report|brief|update))\\b', label: 'podcast / news' },
    { pattern: '\\b(unboxing|haul|tech review|car review|movie review|trailer breakdown)\\b', label: 'review / haul' },
    { pattern: '\\b(highlights?|full match|football|soccer match|cricket|nba|wwe)\\b', label: 'sports content' },
    { pattern: '\\b(recipe|cooking|food challenge|coding|programming|devlog)\\b', label: 'non-music topic' },
    { pattern: '\\b(minecraft|fortnite|valorant|gta|roblox)\\b', label: 'gaming title' },
  ],
  allowPatterns: [],
};

const RULE_CACHE = new Map<string, RegExp>();

function compileRule(pattern: string): RegExp | null {
  const cached = RULE_CACHE.get(pattern);
  if (cached) return cached;
  try {
    const re = new RegExp(pattern, 'i');
    RULE_CACHE.set(pattern, re);
    return re;
  } catch {
    return null;
  }
}

/** Validate a config before saving (invalid regex → error list). */
export function validateRuleConfig(config: ContentRuleConfig): string[] {
  const errors: string[] = [];
  for (const list of [
    ['deny', config.denyPatterns],
    ['allow', config.allowPatterns],
  ] as const) {
    const [name, rules] = list;
    if (!Array.isArray(rules)) {
      errors.push(`${name}Patterns must be an array`);
      continue;
    }
    for (const r of rules) {
      if (!r || typeof r.pattern !== 'string' || typeof r.label !== 'string') {
        errors.push(`${name} rule entries need { pattern, label } strings`);
        continue;
      }
      if (r.pattern.length > 300) {
        errors.push(`${name} pattern too long: ${r.label}`);
        continue;
      }
      if (compileRule(r.pattern) === null) {
        errors.push(`invalid regex in ${name} rule "${r.label}": ${r.pattern}`);
      }
    }
  }
  return errors;
}

const RULES_KEY = 'arph0nx.contentRules';

/** Load config (defaults when absent/corrupt). */
export function loadContentRuleConfig(): ContentRuleConfig {
  try {
    const raw = window.localStorage.getItem(RULES_KEY);
    if (!raw) return DEFAULT_CONTENT_RULE_CONFIG;
    const parsed = JSON.parse(raw) as ContentRuleConfig;
    if (!Array.isArray(parsed.denyPatterns) || !Array.isArray(parsed.allowPatterns)) {
      return DEFAULT_CONTENT_RULE_CONFIG;
    }
    return parsed;
  } catch {
    return DEFAULT_CONTENT_RULE_CONFIG;
  }
}

/** Persist a validated config. Throws with the error list when invalid. */
export function saveContentRuleConfig(config: ContentRuleConfig): void {
  const errors = validateRuleConfig(config);
  if (errors.length > 0) {
    throw new Error(`Content rules not saved: ${errors.join('; ')}`);
  }
  try {
    window.localStorage.setItem(RULES_KEY, JSON.stringify(config));
  } catch {
    throw new Error('Content rules not saved: storage unavailable.');
  }
}

/** Restore factory defaults. */
export function resetContentRuleConfig(): void {
  try {
    window.localStorage.removeItem(RULES_KEY);
  } catch {
    // ignore
  }
}

export interface ContentJudgeResult {
  verdict: ContentVerdict;
  reasons: string[];
}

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
 * `config` defaults to the admin-configurable rules (factory defaults when
 * none saved). Deny rules win over allow rules; only an official music marker
 * in the title can soften a deny match into "uncertain" review.
 */
export function judgeContent(
  input: ContentJudgeInput,
  config: ContentRuleConfig = DEFAULT_CONTENT_RULE_CONFIG
): ContentJudgeResult {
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

  // 1) Configurable deny rules (obvious non-music) — deny wins over allow.
  for (const rule of config.denyPatterns) {
    const re = compileRule(rule.pattern);
    if (!re) continue;
    if (re.test(haystack)) {
      const officialMarker = OFFICIAL_TITLE_PATTERNS.some((m) => m.test(title));
      if (!officialMarker) {
        return { verdict: 'reject', reasons: [`matched deny rule: ${rule.label}`] };
      }
      // Official music upload that mentions a non-music topic → keep, review.
      reasons.push(`deny rule matched but title carries an official music marker (${rule.label})`);
      return { verdict: 'uncertain', reasons };
    }
  }

  // 1b) Configurable allow rules (explicit music signals) — recorded only;
  //     they never override a deny match and never force approval of metadata
  //     the provider did not label as music (pass still needs §2/§3 signals).
  for (const rule of config.allowPatterns) {
    const re = compileRule(rule.pattern);
    if (re && re.test(haystack)) {
      reasons.push(`allow rule matched: ${rule.label}`);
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

  const context: string[] = [];
  if (input.contentType) context.push(`content type context: ${input.contentType}`);
  if (input.language) context.push(`language context: ${input.language}`);
  return {
    verdict: 'uncertain',
    reasons: ['no decisive signals — needs human review', ...context],
  };
}

/** Convenience: should this item appear in discovery UI at all? */
export function isDiscoverable(result: ContentJudgeResult): boolean {
  return result.verdict !== 'reject';
}
