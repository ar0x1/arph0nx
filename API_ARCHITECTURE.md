# API, Provider & AI Classification Architecture — arph0nx

## 1. Music Provider Adapters (`/src/providers/providerInterfaces.ts`)

Every external music source implements `MusicProviderAdapter` and outputs normalized `ProviderTrackCandidate` records preserving:

- `sourceProvider`
- `externalProviderId`
- `originalSourceUrl` (`https://`)
- `attribution`
- `playbackMode` (`native_audio` | `embed_video` | `external_link` | `unavailable`)
- `rightsStatus`
- `creatorPermission`

### Current Provider Readiness

| Provider | Status | Notes |
| --- | --- | --- |
| Creator Submissions | `ready` | Enters Firestore `/tracks` as `pending` + `unverified` |
| arph0nx Archive | `ready` | Metadata-only curated reference records |
| Audius Open API | `ready` (live, Milestone 2) | Keyless read-only: search, trending, artists, official `/stream` playback |
| YouTube Data API v3 | `ready` when `VITE_YOUTUBE_DATA_API_KEY` is set, else `awaiting_credentials` | Referrer-restricted browser key; music-category search + official embed playback |
| SoundCloud API | `awaiting_credentials` | Requires approved SoundCloud partner credentials (paid/partner program — stays disabled under the ₹0 rule) |

### Strict Compliance Rules

- Never scrape restricted endpoints or bypass advertisements.
- Never collect user browser cookies or extract unauthorized audio files.
- **API keys in the client bundle:** secrets never live in code or git. The
  YouTube key is a *referrer-restricted browser key* (Google's supported
  pattern for static SPAs) held in gitignored `.env.local` — a deliberate,
  documented deviation from the original "server proxy only" rule because the
  permanent ₹0 budget forbids Cloud Functions/Blaze. HTTP-referrer + API
  restrictions are mandatory; see `PROVIDER_SETUP.md` §2. Audius needs no key
  at all, and no secret Bearer tokens are ever embedded.
- Native audio playback requires `isEligibleForNativePlayback()` to pass
  (`authorized`/`licensed`/`creative_commons` AND `granted`/`not_required`);
  the global player enforces this gate before playing any `native_audio` URL.
- Never download, re-encode, or re-host third-party audio/video. Audius plays
  through the official `/v1/tracks/{id}/stream` endpoint; YouTube plays only
  through the official embedded player.

### Live Integration Details (Milestone 2)

- **Adapters:** `src/providers/audius/AudiusProvider.ts` and
  `src/providers/youtube/YouTubeProvider.ts`, both implementing
  `MusicProviderAdapter` (`search`, `trending`, `discover`, `searchArtists`,
  `getArtist`, `getArtistTracks`, `getById`, `testConnection`), typed end to
  end, provider code fully separated from UI. Milestone 3 added only optional
  `publishedAfter`/`publishedBefore` parameters (`dateFrom`/`dateTo` discovery
  queries) — the working M2 integrations were not rebuilt.
- **Normalization:** every response becomes a `ProviderTrackCandidate`
  preserving `sourceProvider`, `externalProviderId`, `originalSourceUrl`,
  `attribution`, `playbackMode`, `playbackReference`, `rightsStatus`,
  `creatorPermission`, plus optional `publishedAt`/`channel`/`providerExtra`.
  `src/providers/discovery.ts` then builds local, Track-shaped discovery
  records with `moderationStatus=pending` and prefixed ids (`aud-*`, `yt-*`)
  that are never written to Firestore directly.
- **Deterministic content rules:** `src/providers/contentRules.ts` (rule
  based, no ML) rejects obvious non-music (gaming/vlogs/tutorials/podcasts/
  news), passes strong music signals (provider genre, YouTube music category
  10, official-audio titles), and marks the rest `uncertain` → "needs review".
  Keyword matching never claims to verify content; non-Phonk and non-English
  music is never rejected for being unfamiliar.
- **Genre/language/content-type mapping:** `src/providers/genreMapping.ts`
  maps provider genre strings and search intent onto the Firestore slug
  taxonomy, with the 12 required targeted-search presets (Latest/Drift/
  Brazilian Phonk, Hindi/English Songs, Hindi/English Lo-Fi, Hip-Hop,
  Electronic, Instrumental, Anime/Automotive Edits).
- **Quota & health:** `src/providers/providerStatus.ts` records last
  success/error per provider (dashboard data) and counts YouTube units in
  localStorage with a 5,000/day self-cap, reserving 100 units *before* each
  `search.list`. Results cache for 20 minutes (`useProviderTracks` hook).
- **Import flow:** admins import a result via
  `trackService.importDiscoveredTrack()` → duplicate check on
  `(sourceProvider, externalProviderId)` → `buildPendingImportDoc()` (pure,
  rules-allowlist-verified) → `moderationStatus=pending` under the admin RBAC
  branch → existing approve/reject. No bulk imports, no auto-approval.
- **UI:** `ProviderSection` (Discover, Phonk Universe, Search, Music Edits)
  with source badges, loading/empty/error/retry states, honest
  disconnected/quota states, and admin import buttons;
  `ProviderStatusPanel` in Admin → Providers (full) and Settings → Providers
  (compact).
- **Tests:** `npm run test:providers` (`scripts/providerTests.ts`, mocked
  fetch, offline) — see `PROVIDER_SETUP.md` §5.

## 2. AI Classification Architecture (`/src/services/aiClassificationService.ts`)

Designed for a future server-side Gemini route (`POST /api/classify` using `@google/genai` and `GEMINI_API_KEY` from server environment):

- Evaluates title, description, channel metadata, tags, duration, and audio/transcript context (never title keywords alone).
- Rejects non-music content (`gaming`, `vlog`, `tutorial`, `news`, `podcast`, `non_music_other`).
- Keeps all legitimate non-Phonk genres eligible.
- Routes confidence scores:
  - `>= 0.88` → `approved` (still requires independent rights check)
  - `0.45 – 0.87` → `pending` (sent to `/moderationQueue`)
  - `< 0.45` → `flagged` (sent to `/moderationQueue`)
- **Copyright Separation Invariant:** AI genre/music classification **never** sets `rightsStatus` or `creatorPermission`.

The current `unconfiguredGeminiClassifier` deliberately throws a clear configuration message rather than fabricating classification results.

## 3. Discovery Engine (Milestone 3)

`src/services/musicDiscoveryService.ts` — the centralized coordinator layered
on top of the adapters above:

- `runDiscovery(query: DiscoveryQuery): Promise<DiscoveryResult>` —
  provider fan-out (per-provider outcomes), unified normalization into
  `DiscoveryItem`s, deterministic music-only re-screening (`contentRules`),
  genre/language/content-type/date filters, catalogue cross-reference
  (exact-id pre-import block, cross-provider flagging via
  `duplicateDetection`), request deduplication, 10-minute result cache, and
  activity logging.
- `getDiscoverySettings()/saveDiscoverySettings()` — persisted limits,
  debounce, and per-provider enable flags (`localStorage`, clamped 1–25).
- Partial failure is first-class: disconnected or rate-limited providers
  return honest `not_configured`/`rate_limit`/`quota`/`error` outcomes while
  other providers keep working; warnings are surfaced in the UI.
- Read-only by contract: the engine performs **zero writes** — catalogue
  writes happen only through `trackService.importDiscoveredTrack` after
  explicit admin review.
- No AI/ML anywhere in the pipeline; filtering is pure rule logic.

Supporting services:

| Service | Purpose |
| --- | --- |
| `src/services/duplicateDetection.ts` | Normalized identity comparison + cross-provider flagging (pure functions) |
| `src/services/discoveryLog.ts` | Last-50 discovery searches in `localStorage` (no Firestore collection) |
| `src/services/trackService.ts` | + `buildPendingImportDoc`, `importDiscoveredTrack`, `ensureArtistSourceReference`, `buildMetadataPatch`, `adminUpdateTrackMetadata`, `listTracksByModeration`, provider-filtered catalogue queries, `verifyPlaybackReference` |

### Firestore index declaration (reviewed)

`firestore.indexes.json` gained one **additive** composite index required by
provider-filtered catalogue queries —
`tracks: moderationStatus ASC, isMusicRelated ASC, sourceProvider ASC,
createdAt DESC`. Services include bounded fallbacks until it is deployed
(`firebase deploy --only firestore:indexes`). No existing index, rule, or
document was modified.
