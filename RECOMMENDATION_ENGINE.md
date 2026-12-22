# Recommendation Engine — Rule-Based Personalised Discovery (Milestone 5)

Deterministic, transparent, zero-cost music discovery. **No AI, no ML, no
Gemini/OpenAI, no paid APIs, no Cloud Functions, no Firestore collections
beyond the existing ones, no rules changes.** Every recommendation is a sum
of documented numbers you can reproduce by hand.

- Core module: `src/services/recommendationService.ts` (pure — no Firebase,
  no React, no network).
- Device preferences: `src/services/preferenceStore.ts` (localStorage).
- Section hook: `src/hooks/usePersonalizedSections.ts`.
- Components: `src/components/reco/*` (8 spec-named sections) rendered by
  `src/views/DiscoverView.tsx` via the shared `src/components/CardSection.tsx`.
- Tests: `npm run test:recommendations` → `scripts/recommendationTests.ts`
  (97 assertions, offline, deterministic).

---

## 1. Taste signals (`buildTasteSignals`)

Built **only from data passed in by the caller** — the signed-in user's own
account profile, favourites, history and device preferences. There is no
global "popularity" table, no cross-user data, no analytics collection.

| Signal | Source | Notes |
| --- | --- | --- |
| `preferredGenres` | Firestore `users/{uid}.preferredGenres` (≤20, rules-allowlisted) | Account-level |
| `preferredLanguages` | Firestore `users/{uid}.preferredLanguages` (≤10) | Account-level |
| `preferredSubgenres` / `contentTypes` / `favoriteArtists` | localStorage `arph0nx.recoPrefs` (≤20 / ≤7 / ≤30) | Device-level, see USER_PREFERENCES.md |
| `favoriteIds`, `favoriteSeeds`, `favoriteArtists` | `favoriteService` list + resolved track metadata | Seeds include favourites whose track is no longer in the catalogue (metadata of the favourite record) |
| `artistFreq`, `genreFreq`, `tagFreq`, `subgenreFreq` | favourites (weight **1**) + listening history (weight **2**) | "Most-frequently-played" driver |
| `recentTrackIds` | first **15** distinct history track ids, most-recent-first | Suppression window |
| `recentEntries` | history entries with `progressSec` / `completed` | Resume points |

Caps: history signal entries ≤ **12**, recent window ≤ **15** ids, favourites
≤ **30** seeds (bounded by `favoriteService` limits). No real-time listeners;
signals recompute only when the fetched app state changes.

## 2. Track scoring (`scoreTrack`) — exact weights

```
score = preferredGenrePrimary (30)   when primaryGenre ∈ preferredGenres
      + preferredGenreMember  (18)   when any genre ∈ preferredGenres
      + preferredLanguage     (12)   when language ∈ preferredLanguages
      + preferredContentType   (6)   when contentType ∈ preferredContentTypes
      + favoriteArtist        (20)   when artist ∈ pinned artists OR artistFreq ≥ 3
      + artistAffinity         …     otherwise round(min(freq,4)/4 × 8) when freq ≥ 2
      + similarToFavorite      …     round(bestSimilarity × 18) when best ≥ 0.01
      + genreFrequency         …     round(genreFreq / maxGenreFreq × 10) for a genre of the track
      + freshness7d           (10)   0 < age ≤ 7 days
      + freshness30d           (5)   7 < age ≤ 30 days
      + phonkFlagship          (5)   track touches the Phonk family (flagship, never exclusive)
      + recentPlayPenalty    (−25)   trackId ∈ first 15 distinct history ids
```

Weights live in the exported `RECO_WEIGHTS` constant — change them there and
the tests re-derive the arithmetic. Every score carries a human-readable
`reasons[]` array (transparency / debugging).

**Recency of history itself** is handled by the `recentTrackIds` window (a
track drops out of suppression once it leaves the15 most recent distinct
plays); there is no decay multiplier — the model stays deterministic and
explainable.

## 3. Similarity (`similarityScore`) — metadata only, never audio

Weighted sum over **catalogue metadata**, normalised to [0, 1], missing
metadata tolerated (missing fields contribute 0, never crash):

```
0.50 × primaryGenreMatch        (primaryGenre equality)
0.25 × sharedGenreMember        (only when primary genres differ)
0.15 × jaccard(subgenres)
0.15 × jaccard(tags)
0.15 × artistMatch              (case-insensitive)
0.05 × languageMatch            (only for meaningful languages: English, Hindi,
                                 Japanese, Korean, Portuguese, Spanish)
```

Subgenre/tag Jaccard: `|A ∩ B| / |A ∪ B|` over normalised sets; empty sets
score 0 (two empty tag lists are **not** evidence of similarity). Result is
clamped to [0, 1].

> **Honesty boundary:** this is *metadata* similarity. arph0nx never claims
> audio-level similarity — there is no audio ML, no fingerprinting, no
> feature extraction of any kind.

## 4. Sections (`buildPersonalizedSections`) — spec order

| # | Key | Row | Eligibility |
| --- | --- | --- | --- |
| 1 | `madeForYou` | **Made for You** | Always (empty → honest empty-state message) |
| 2 | `becauseYouListen` | **Because You Listen To…** | ≥1 genre frequency in history/favourites |
| 3 | `favouriteGenres` | **Your Favourite Genres** | ≥1 preferred genre |
| 4 | `similarMusic` | **Discover Similar Music** | ≥1 favourite (seed); excludes the seeds themselves, similarity ≥ 0.25 |
| 5 | `discoverArtists` | **Discover New Artists** | Any non-heavy artist: excluded when `artistFreq ≥ 3` or pinned; **one track per artist** |
| 6 | `continueListening` | **Continue Listening** | ≥1 resolvable history entry; `resumeById` carries resume seconds |
| 7 | `freshDiscoveries` | **Fresh Discoveries** | Catalogue sorted by `createdAt` desc |
| 8 | `exploreGenres` | **Explore Outside Your Taste** | Taste profile exists; **zero** genre/subgenre overlap with taste; deterministic daily rotation (FNV-1a hash seed `YYYY-MM-DD`) |
| 9 | `phonkPicks` | **Phonk Picks** | Always — flagship row (Phonk family = `phonk`, `drift-phonk`, `brazilian-phonk`, `memphis-phonk`) |

Rules:

- **Duplicate suppression:** within every recommendation row `rankTracks`
  collapses duplicate ids, honours `excludeIds`, and drops recently-played
  tracks. Across rows, the builder prefers tracks not already shown; if that
  would leave a row empty (small catalogues) it falls back to overlap rather
  than emitting a dead row (documented, tested).
- **Empty sections are omitted** (except Made for You + Phonk Picks) so new
  users are not buried in empty rows.
- **Continue Listening resume:** `resumePointFor(entry)` returns
  `progressSec` only when `progressSec ≥ 5` **and** `completed !== true`.
  The player applies it via `PlayOptions.resumeAt` — native audio seeks on
  `loadedmetadata`; controllable YouTube embeds seek on `onReady`; manual
  seek or a track change discards it. If the source cannot seek (read-only
  embed), playback honestly starts at 0.

## 5. Guest vs signed-in (`DiscoverView`)

- **Guests** (not signed in): the existing editorial sections — Featured
  Music, Trending Music (real provider data), Latest Releases, Phonk teaser
  — plus an honest *"Made for You — sign in to personalise"* prompt. Guests
  **never** see fabricated personalised recommendations. Browsing stays open
  without an account.
- **Signed in:** the personalised block renders directly under the hero and
  supersedes Featured/Trending/Latest (their content is fully covered by the
  nine rows above; guests keep them).
- Data flows only through `src/services/*`; UI components never touch
  Firestore directly.

## 6. Privacy & security

- Signals are built from **the requesting user's own** profile, favourites
  and history only — there is no code path that reads another user's data,
  no cross-user tracking, no new analytics collections, no selling/sharing.
- **`firestore.rules` is unchanged.** Account preferences use only the
  existing rules-allowlisted fields (`preferredGenres`,
  `preferredLanguages`); extended preferences live in localStorage and are
  never uploaded.
- History stays private to `users/{uid}/history/…` under the existing rules.
- All queries are bounded (`LIMITED_HISTORY_READ`, ≤30 favourites seed cap,
  section limits of 6–24), read once (no listeners), reuse the catalogue
  already fetched by `AppContext`, and cache non-sensitive results in React
  state — zero extra Firestore reads, zero writes for recommendations.

## 7. Fallbacks (no invented data)

| Situation | Behaviour |
| --- | --- |
| New user, no history/favourites | Made for You (intrinsic scores: preferred genre, freshness, flagship) + Phonk Picks + Fresh Discoveries + honest empty-section messages elsewhere |
| Empty favourites | `similarMusic` omitted; Made for You still ranks from preferences |
| Missing preferences | Sections omitted; onboarding prompt (dismissible) offers setup |
| Empty catalogue | Honest "No catalogue entries yet" empty states — **never** fabricated tracks or play counts |
| Unavailable / non-playable entry | Sections only contain approved catalogue tracks; playback honesty rules of M4 still apply |
| Disconnected providers | Existing provider-status UI; recommendations operate on whatever catalogue is fetched |

## 8. Known limitations

1. **Metadata similarity only** — two tracks with identical metadata can
   still sound different; no audio analysis exists or is claimed.
2. **Device-split preferences** — genres/languages sync across devices via
   the account; subgenres/content types/artists are per-device (a Firestore
   rules/schema change would be required to sync them — deliberately not
   done under the zero-budget / rules-freeze constraint).
3. **Cross-section overlap fallback** — on very small catalogues two rows
   may share a track (better than an empty row).
4. **No collaborative signals** — no other users' behaviour influences your
   feed (by design, §10 privacy).
5. **Frequency caps** — artist affinity saturates at 4 plays and genre
   frequency normalises against the most-played genre; ties break
   deterministically by title/id, so ordering is stable but can look "flat"
   for brand-new accounts.
6. **Freshness** relies on catalogue `createdAt`; entries without a
   timestamp simply get no freshness bonus (never a fabricated one).

## 9. Verification (2026-12-20)

- `npm run lint` → 0 errors
- `npm run build` → OK
- `npm test` → providers **228** + player **116** + recommendations **97** = **441 passed**
- `npx eslint firestore.rules` → 0 errors
- `node scripts/smoke.mjs` → SMOKE OK (20 checks)
- Dev server `:3000` → HTTP 200
