# Discovery Engine — arph0nx (Milestone 3)

A real, zero-cost music discovery engine: centralized multi-provider search,
deterministic music-only filtering, an extensible genre/language taxonomy, and
a dedicated discovery interface. **No AI/ML, no paid services, no background
crawlers, no Cloud Functions.**

---

## 1. Architecture

```
UI (DiscoveryPanel / DiscoveryView / Admin → Discovery)
        │
        ▼
MusicDiscoveryService  ← src/services/musicDiscoveryService.ts
        │  · provider fan-out (Promise.all, partial-failure tolerant)
        │  · unified normalization (ProviderTrackCandidate → Track)
        │  · deterministic re-screening (contentRules + admin config)
        │  · genre / language / content-type / date filters
        │  · duplicate flagging (never merging)
        │  · request dedup + 10-min cache + activity log
        ▼
AudiusProvider · YouTubeProvider   ← src/providers/* (Milestone 2, reused)
        │
        ▼
Official provider APIs (read-only) · YouTube quota reserved before each call
```

### Key modules

| Module | Role |
| --- | --- |
| `src/services/musicDiscoveryService.ts` | Centralized engine: `runDiscovery(query)`, settings, cache, dedup |
| `src/hooks/useDiscovery.ts` | React binding (loading/error/outcomes/warnings/reload) |
| `src/components/DiscoveryPanel.tsx` | Discovery control panel (§5 of the spec) |
| `src/components/DiscoveryCard.tsx` | Unified result card (provider badge, availability, flags) |
| `src/views/DiscoveryView.tsx` | Control panel + nine dynamic collections |
| `src/providers/contentRules.ts` | Deterministic, admin-configurable allow/deny rules |
| `src/providers/genreMapping.ts` | Genre/language taxonomy, presets, mapping |
| `src/services/duplicateDetection.ts` | Normalized identity + cross-provider flagging |
| `src/services/discoveryLog.ts` | Browser-local activity log (no Firestore changes) |

## 2. Unified result format

Every provider result becomes a `DiscoveryItem`:

```ts
{
  track: Track;              // unified normalized record (moderationStatus: 'pending')
  candidate: ProviderTrackCandidate; // original provider metadata, verbatim
  provider: 'audius' | 'youtube';
  providerLabel: 'Audius' | 'YouTube'; // original provider always identified
  availability: 'streamable' | 'embed' | 'external' | 'unavailable';
  contentVerdict: 'pass' | 'uncertain';
  contentReasons: string[];
  catalogueMatches: IdentityMatch[];  // exact identity already in catalogue
  crossProviderDuplicate: boolean;    // same identity on another provider
}
```

Discovery ids are local-only (`aud-*`, `yt-*`) and are never written to
Firestore; only the admin import flow creates catalogue documents.

## 3. Supported discovery features

- **Search across providers** — one query fans out to every selected provider;
  partial failures return partial results plus honest per-provider outcomes.
- **Search by title / artist** — free text (debounced, `settings.debounceMs`).
- **Genre filter** — Firestore slug taxonomy; `phonk` matches the phonk family.
- **Language filter** — `SUPPORTED_LANGUAGES` (English, Hindi, Japanese,
  Korean, Portuguese, Spanish, Other, Instrumental, Unknown). The engine
  augments provider queries with the language term and then matches the
  returned metadata (`languageMatches`) — never inventing metadata.
- **Content-type filter** — `ContentType` select; an `edit` filter accepts all
  edit subtypes.
- **Latest releases** — `mode: 'latest'`; YouTube uses `order=date` +
  `publishedAfter/Before`; Audius sorts by `release_date` client-side.
- **Trending** — Audius `/tracks/trending` (real provider popularity). YouTube
  Data API v3 has **no trending endpoint**, so YouTube "trending" is
  relevance-ordered search and the engine appends a warning saying exactly
  that — rankings are never invented.
- **Date range** — `dateFrom`/`dateTo` (YouTube server-side; Audius via
  publication-date metadata; items without metadata are excluded when a range
  is set — honestly, not silently).
- **Music video / music edit metadata** — via `contentType` + edit presets;
  `videoId`, publication date, channel, thumbnails, official source URL.
- **Pagination** — YouTube `nextPageToken` ("Load more"); Audius serves one
  bounded page (no cursor support) and the UI says so.

## 4. Music-only filtering (deterministic, no AI)

`contentRules.judgeContent(input, config)`:

1. **Deny rules** (admin-configurable regex list, defaults = gaming, vlogs,
   tutorials, podcasts/news, reviews, sports, non-music topics) → `reject`.
   Only an *official music marker* in the title downgrades a deny match to
   `uncertain`.
2. **Allow rules** (admin-configurable) are recorded as supporting reasons —
   they never override a deny match.
3. Provider genre / YouTube music category / strong title signals → `pass`.
4. Everything else → `uncertain` → cards show **"Needs review"** and imports
   always land `pending` for human review.

Rules are stored in localStorage (`arph0nx.contentRules`), validated on save
(invalid regex rejected), and resettable to factory defaults. The engine
re-screens every provider result with the current config.

**Honesty invariant:** keyword rules catch *obvious* non-music; they never
claim to verify content. Legitimate non-Phonk/non-English music is never
rejected for being unfamiliar.

## 5. Discovery control panel

`DiscoveryView → DiscoveryPanel` (also embedded in Admin → Discovery):

- Provider selector (All / Audius / YouTube), genre, language, content type
- Search input (debounced, Enter or Search button), Search / Latest / Trending
  mode chips, from/to date range
- Configurable results-per-provider (5/8/12/20 — persisted, clamped 1–25)
- Request deduplication + 10-minute result cache (repeat navigation spends
  zero quota), manual Refresh (force), Reset
- Cards show provider source, artwork, artist, title, genre chips, language,
  publication date, availability, review/duplicate flags, play, and the
  original-source link
- Loading / empty / per-provider error / retry states; quota readout
- Nothing is requested until the user interacts (no quota spent on page load);
  disconnected providers show honest setup errors, never fabricated results

## 6. Dynamic collections (DiscoveryView)

| Collection | Source | Notes |
| --- | --- | --- |
| Latest Discoveries | Live providers | newest publication dates, both providers |
| Latest Phonk | Live providers | phonk family filter |
| Trending Phonk | Audius | real Audius trending order |
| Recently Added | Firestore | newest approved catalogue entries |
| Latest Hindi Music | Live providers | language-augmented query |
| Latest English Music | Live providers | language-augmented query |
| Lo-Fi Collection | Audius | open Audius catalogue |
| Trending Music Edits | Live providers | relevance-ordered, no invented rankings |
| Featured Music | Firestore | admin-featured genres |

Provider rows are badged **Audius/YouTube** ("external search results — not
catalogue entries"); Firestore rows are badged **Catalogue**. Every provider
collection passes through the same engine (dedup/cache/quota guards).

## 7. Zero-cost automation rules

- **User-triggered only** — nothing runs in the background; collections load
  on page view (cached), panel runs on interaction.
- **Manual refresh** — force flag bypasses cache deliberately.
- **Configurable request limits** — per-provider page size (1–25, default 12).
- **Debounced searching** — default 400 ms (configurable 150–2000 ms).
- **Safe caching** — 10-minute TTL, max 30 entries, keyed by full query.
- **Request deduplication** — identical in-flight queries share one promise.
- **Duplicate prevention** — see `CATALOGUE_MANAGEMENT.md`.
- **Discovery activity log** — last 50 searches in localStorage (browser-local
  by design: **no new Firestore collection, no schema/rules changes**).
- **Graceful quota pause** — YouTube units are reserved *before* each request;
  at the 5,000/day self-cap the engine returns an honest quota outcome and
  the UI shows it. No unlimited crawling, no paid proxies.

## 8. Firestore safety

- All catalogue reads/writes remain in `trackService` / `artistService` /
  `genreService`; UI components never touch `firebase/firestore` directly.
- Database ID, project, rules, and blueprint unchanged (`npx eslint
  firestore.rules` → 0 errors).
- One **reviewed, additive** composite index was declared in
  `firestore.indexes.json` for provider-filtered catalogue queries:
  `tracks(moderationStatus ASC, isMusicRelated ASC, sourceProvider ASC,
  createdAt DESC)`. Services contain bounded fallbacks while it deploys;
  deploy with `firebase deploy --only firestore:indexes` when convenient.

## 9. Performance

- Debounced inputs; bounded limits everywhere (queries ≤ 50, panels ≤ 25/
  provider); Firestore pagination cursors retained; per-provider parallel
  fan-out with independent failure handling; result caching; minimal writes
  (one document per explicit import); no full-collection scans (duplicate
  scans operate on loaded pages only, exact guard is server-side).

## 10. Testing

`npm run test:providers` — **228 offline assertions**, including:
Audius + YouTube discovery through the engine, unified normalization,
genre/language/content-type/date filtering, configurable rule
allow/deny/validation, music-only rejection, duplicate detection
(normalized identity, cross-provider flags, scan groups), pending-import
overrides, admin approval permission gate, provider failure/rate-limit/
quota handling, metadata patch validation, playback verification paths,
activity log, settings clamps.

Plus `npm run lint`, `npm run build`, `npx eslint firestore.rules`, and
`node scripts/smoke.mjs` (runtime render of all views incl. Discovery).
