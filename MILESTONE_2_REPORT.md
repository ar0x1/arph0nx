# Milestone 2 — Provider Integrations Report

**Branch:** `arena/1367ec46-arph0nx` (session-fixed; the task text named
`feat/music-provider-integrations`, but Arena sessions work on one
session-tracked branch — noted as the only deviation)
**Date:** 2026-12-20 · **Budget:** ₹0 verified throughout (no Blaze, no paid
APIs, no Cloud Functions, no Firebase Storage, no billing)

---

## 1. Providers connected

| Provider | State | What works live |
| --- | --- | --- |
| **Audius Open API** | ✅ **Connected, keyless** | Track search, trending, genre/query discovery, artist search, artist profiles, artist tracks, track metadata, artwork, official `/v1/tracks/{id}/stream` playback, source attribution. Verified live from the workspace on 2026-12-20 (search, trending, users/search all returned real data keyless). |
| **YouTube Data API v3** | ⚠️ **Code complete — needs your free key** | Music-category searches (`type=video`, `videoCategoryId=10`, `safeSearch=strict`, targeted queries + `order=date`), video metadata (title, channel, publishedAt, thumbnails, videoId), channel info, official embedded playback, quota accounting. Without a key every YouTube section shows an honest **disconnected state with exact setup steps** (no fabricated results). |
| SoundCloud | ❌ Disabled (documented) | Partner credentials unavailable at ₹0 — registry entry stays `awaiting_credentials`, adapter slot preserved. |

**Adapter architecture:** `src/providers/audius/AudiusProvider.ts` and
`src/providers/youtube/YouTubeProvider.ts` extend the existing
`MusicProviderAdapter` contract in `providerInterfaces.ts` (extended with
`trending`, `discover`, `searchArtists`, `getArtist`, `getArtistTracks`,
`ProviderArtistSummary`, `ProviderPage`, typed `ProviderError`). Provider code
is fully separate from UI; everything is typed TypeScript.

## 2. Credentials still required

- **Audius:** none (read-only needs no key; optional free keys exist at
  api.audius.co/plans — deliberately unused, no secret Bearer tokens in
  frontend code).
- **YouTube:** `VITE_YOUTUBE_DATA_API_KEY` in gitignored `.env.local`
  (~5-minute setup, free): Google Cloud Console → enable *YouTube Data API v3*
  → create key → restrict to **HTTP referrers** + allow only that API → paste
  into `.env.local` → restart dev. Full walkthrough: `PROVIDER_SETUP.md` §2.
  An unrestricted key must never be committed — only referrer-restricted keys
  are accepted by design (`getYouTubeApiKey` reads env only, never hardcodes).
- `.env.example` created (referenced by docs but previously missing).

## 3. Working search

- **Audius:** free-text search, trending feed, and genre-targeted discovery
  (slugs → query text) — exercised live against the real API.
- **YouTube:** targeted searches for the required intents — Latest Phonk,
  Drift/Brazilian Phonk, Hindi/English Songs, Hindi/English Lo-Fi, Hip-Hop,
  Electronic, Instrumental, Anime/Automotive Music Edits — via 12 presets in
  `genreMapping.ts` (`DISCOVERY_PRESETS`), plus free-text search.
- **UI wiring:** Discover (Audius trending), Phonk Universe (Audius phonk +
  YouTube Latest Phonk), Search (Audius always-on + YouTube behind an explicit
  *Search YouTube* opt-in), Music Edits (YouTube on anime/automotive/drift
  categories), Genres → routes into Search with live provider results for the
  chosen genre.
- Results carry **source badges (Audius/YouTube)**, original-source links,
  loading/empty/error/retry states, 20-minute caching, and genre/language
  intent mapping. Disconnected providers never fabricate tracks.

## 4. Working playback

- **Audius:** official `/v1/tracks/{id}/stream` endpoint → shared native
  `<audio>` element for streamable tracks; non-streamable tracks honestly
  fall back to an external "open on Audius" link. Nothing downloaded/rehosted.
- **YouTube:** official `youtube-nocookie` embedded player only (existing
  `EmbedPreview`/`GlobalPlayerBar`); ads intact; no scraping, cookies, or
  media extraction anywhere.
- The player now enforces `isEligibleForNativePlayback()` (rights + permission
  gate) before any native audio plays — unverified native sources show an
  honest unsupported state.
- Nav + global player state preserved across all sections; provider cards
  play with proper queue/source labels (`… · Audius` / `… · YouTube`).

## 5. Firestore integration status

- **No schema, rules, index, blueprint, or project-setting changes.**
  `firestore.rules` untouched (re-linted clean), `firestore.indexes.json`
  untouched (existing `(sourceProvider, externalProviderId)` index powers the
  duplicate guard), existing database ID/config preserved.
- Provider results are **local-only** (`aud-*`/`yt-*` ids, `moderationStatus:
  pending`, `submittedBy: provider-discovery`); they are blocked from
  favourites, playlists, and listening history until imported.
- **Admin import flow:** *Save to catalogue (pending)* →
  `trackService.importDiscoveredTrack()` → duplicate check →
  `buildPendingImportDoc()` (pure; verified to satisfy the exact
  `isValidTrack` key allowlist) → pending document under the **admin RBAC
  branch** → existing approve/reject moderation. Nothing auto-approves; no
  bulk imports; discovery cards import one at a time.

## 6. Quota limits

- YouTube `search.list` = **100 units**; arph0nx self-caps at **5,000
  units/day** (half of Google's 10,000 default), counted in localStorage and
  reserved *before* each request — exhaustion shows an honest
  "quota until midnight Pacific" state instead of doomed calls.
- 20-minute result cache + Search-view explicit YouTube opt-in + on-demand
  Edits sections keep real daily usage far below the cap.
- Admin → Providers shows a live quota bar (used/cap, reset time).
- Audius: keyless rate limits (HTTP 429 handled as an honest retry state).

## 7. Tests / build results (all executed)

| Check | Command | Result |
| --- | --- | --- |
| Types | `npm run lint` (tsc --noEmit) | ✅ 0 errors |
| Build | `npm run build` | ✅ built (bundle 1,030 kB / 301 kB gzip; existing chunk-size warning only) |
| Provider suite | `npm run test:providers` (new; mocked fetch, offline) | ✅ **114 assertions passed** — both providers' search + normalization, duplicate detection, genre mapping, non-music filtering (incl. honest `uncertain`), failure handling (network/429/5xx/not-configured), quota-cap enforcement before fetch, pending-import document shape vs rules allowlist, admin approval permission gate, playback source selection + rights eligibility |
| Rules lint | `npx eslint firestore.rules` | ✅ 0 errors |
| Runtime smoke | `node scripts/smoke.mjs` | ✅ SMOKE OK (all views incl. new provider sections render; offline fallback intact) |
| Live API checks | fetch_page against Audius | ✅ `/tracks/search`, `/tracks/trending`, `/users/search` keyless, real data |

## 8. Remaining issues / honest limitations

1. **YouTube needs your key** — until `VITE_YOUTUBE_DATA_API_KEY` is set,
   YouTube sections show disconnected states (by design). Live browser
   verification of the YouTube path awaits the key (the sandbox cannot reach
   googleapis.com; the adapter is covered by mocked-fetch tests).
2. **Content screening is keyword-rule-based and says so** — it rejects
   obvious non-music and flags uncertainty as "Needs review"; it never claims
   to verify content. Uncertain items stay importable only into the pending
   queue.
3. **Artist UI** — artist search/profile methods are implemented and tested
   at the adapter level; the views expose tracks (no dedicated artist page in
   scope).
4. **Branch deviation** — work landed on session branch
   `arena/1367ec46-arph0nx` instead of `feat/music-provider-integrations`
   (session rules); PR #1 updated with this milestone.
5. **SoundCloud** remains disabled permanently under the ₹0 rule.

## 9. Files delivered

New: `src/providers/{contentRules,genreMapping,providerStatus,discovery}.ts`,
`src/providers/audius/AudiusProvider.ts`, `src/providers/youtube/YouTubeProvider.ts`,
`src/hooks/useProviderTracks.ts`, `src/components/{ProviderSection,ProviderStatusPanel}.tsx`,
`scripts/providerTests.ts`, `PROVIDER_SETUP.md`, `.env.example`,
`MILESTONE_2_REPORT.md`.

Extended: `providerInterfaces.ts`, `trackService.ts`,
`playerContext.tsx`, `appContext.tsx`, `DiscoverView`, `PhonkView`,
`SearchView`, `EditsView`, `GenresView`, `SettingsView`, `AdminView`,
`API_ARCHITECTURE.md`, `ARENA_HANDOFF.md`, `FIREBASE_SETUP.md`, `README.md`,
`package.json` (`test:providers` script).

**Dev preview:** https://3000-ijhmuqooc3ibs16taxg7l.e2b.app (live, HMR).
