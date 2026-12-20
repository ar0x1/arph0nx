# Catalogue Management — arph0nx (Milestone 3)

How discovered music becomes approved catalogue content: the eight-step import
workflow, duplicate protection, metadata editing, moderation, and the admin
catalogue interface. **Catalogue data stays in Firestore; playback stays on
official external players; nothing is uploaded to Firebase Storage.**

---

## 1. Data model (unchanged schema)

Catalogue entries are Firestore `tracks` documents validated by the existing
`isValidTrack` guard and protected by the existing security rules:

- Only **approved** tracks are publicly readable (`moderationStatus ==
  'approved'`).
- Public clients can never write catalogue documents.
- Admin clients may update metadata only with `id/submittedBy/createdAt/
  discoveredAt` unchanged and a fresh `updatedAt` timestamp (used by metadata
  editing and archive/unarchive).
- Moderation transitions stay server-side through the admin moderation
  permission (`adminUpdateTrackModeration`).

New documents created by discovery import use existing fields only:

| Field | Value |
| --- | --- |
| `id` | `imp-<timestamp>-<random6>` (discovery ids never persist) |
| `moderationStatus` | `'pending'` |
| `submittedBy` | `'provider-discovery'` |
| `rightsStatus` | provider-derived (`LICENSED`/`NOT_REQUIRED` native, `UNVERIFIED` external) |
| `creatorPermission` | `provider-provided` for open providers, `admin-provided` otherwise |
| `discoveredAt` | `serverTimestamp()` (now a rules-verified field) |
| `language`, `tags` | admin overrides from the import step |

## 2. Eight-step import workflow (§6)

Implemented by `ImportWizardModal` + `trackService.importDiscoveredTrack`:

1. **Search** — DiscoveryPanel / DiscoveryView / Admin search returns live
   provider results.
2. **Display normalized** — each result shown as a unified `DiscoveryItem`
   with the original provider clearly identified.
3. **Admin review** — admin reviews title/artist/artwork/source/availability
   and can search within the wizard.
4. **Duplicate check** — duplicates are **pre-import blockers** (§7). Exact
   provider-id duplicates and normalized-identity matches must be dismissed
   with a recorded reason before continuing; cross-provider candidates are
   flagged as `suspected` (confirmable) and require the same acknowledgement.
5. **Verify original source + playback eligibility** — "Verify source" opens
   the official source; the service-derived `availability` determines
   playback mode (`native_audio` vs `external_link`). Unavailable sources
   show an honest state instead of a fake stream URL.
6. **Assign genre/language/tags** — pick from Firestore taxonomy, select a
   supported language, free-form tags; language/tags overrides are recorded
   on the pending document.
7. **Submit pending** — `importDiscoveredTrack` writes the validated pending
   document (admin authorization required).
8. **Approve/reject** — approve/reject/archive with `rightsStatus` selection,
   through the existing admin authorization path. Only approved tracks become
   publicly readable.

The panel then offers "Open catalogue" (Admin overview) for approval.

## 3. Duplicate detection policy (§7)

Implemented in `src/services/duplicateDetection.ts` (pure, offline-testable):

| Identity | Rule |
| --- | --- |
| Exact | same `sourceProvider` + same `externalId` → **duplicate**, blocked |
| Strong | same provider + same URL (`youtube.com/watch?v=`, `audius.co/track/`) → **duplicate**, blocked |
| Normalized | provider-agnostic: title+artist similarity ≥ 0.85 (bigram Dice, diacritics/punctuation stripped) **and** release years within ±1 year (when both known) → **suspected cross-provider** flag |
| Guard | never a cross-provider merge/flag without high-confidence title+artist+year agreement — same recording only |

- `scanDuplicateIds(discoveryItems, existingTracks)` runs pre-import and
  returns `{ exact, suspected }`.
- `findDuplicateGroups(tracks)` powers the catalogue manager's duplicate
  scan (grouped by provider id / normalized identity over loaded entries).
- **No incorrect cross-provider merges ever occur** — cross-provider matches
  are flags for admin confirmation, never automatic action.
- Provider-specific source references are always kept (`sourceProvider`,
  `externalProviderId`, `sourceUrl` on every document), and repeated imports
  of the same provider item are prevented by the exact guard + Firestore
  rules (external-id uniqueness).

## 4. Admin catalogue interface (§8)

`src/components/admin/CatalogueManager.tsx` — renders in Admin → Overview:

- **Status tabs** — Approved / Pending / Rejected / Archived / All
- **Search** — title/artist search (paged search for approved, bounded
  client search otherwise)
- **Filters** — provider, genre, language (provider/genre/language filter
  requirement fully covered on the approved view; other tabs are bounded
  lists that filter client-side)
- **Pagination** — cursor paging on approved (50/page) with an end note
- **Metadata editing** — edit modal (title, artist, primary genre, language,
  content type, tags) → `buildMetadataPatch` (minimal diff, validated by
  `isValidTrack`, slug-checked genre) → `adminUpdateTrackMetadata`
- **Moderation actions** — approve/reject/archive/unarchive via
  `adminUpdateTrackModeration` (server-side rules gate)
- **Playback reference review** — inline "Verify playback" per row runs
  `verifyPlaybackReference` (Audius native verification, YouTube id check,
  external-link liveness with a short timeout; honest results, no fabricated
  URLs)
- **Duplicate detection** — "Scan duplicates" over loaded entries shows
  normalized-identity groups with an explanation that exact provider-id
  uniqueness is enforced server-side
- Bounded queries throughout (≤ 50 per view, cursors for paging) — no
  unbounded reads

Admin → Discovery (`DiscoveryDashboard`) adds the §12 panel: pipeline counts,
latest-searches activity log, last success/error, quota warnings, provider
status, duplicate scan, and the full discovery panel.

## 5. Genre & language administration

- Genres tab: **suggested taxonomy chips** (classical, indie, lofi, r&b, …)
  add missing official genres via `genreService.upsertGenre` — existing slugs
  are never overwritten; `Genre` documents store only the official `slug`
  and `name`.
- Language: manual selection from `SUPPORTED_LANGUAGES` at import and edit
  time; provider language metadata is used when available.
- Admins can always correct genre/language through the edit modal — provider
  metadata is a suggestion, never a cage.

## 6. Rules, indexes, and verification

- **Rules unchanged** — `npx eslint firestore.rules` → 0 errors; approval is
  enforced by Firebase Security Rules, not frontend state.
- **Indexes** — one reviewed additive composite index declared in
  `firestore.indexes.json` (`moderationStatus + isMusicRelated +
  sourceProvider + createdAt` on `tracks`) for provider-filtered catalogue
  queries; bounded fallbacks exist in the service until deployed with
  `firebase deploy --only firestore:indexes`.
- **No unrelated data touched** — only documents created through the import
  flow, plus admin edits to those/other tracks through existing admin paths.
- **Zero cost** — no Cloud Functions, no Firebase Storage, no paid APIs;
  duplicate scans and imports run only when an admin triggers them.

## 7. Known limitations

- Duplicate scans operate on loaded pages (exact provider-id uniqueness is
  enforced server-side regardless).
- YouTube availability checks cannot verify playability without the Data API
  key — `unavailable`-state YouTube tracks import with `unverified` rights
  and an honest note.
- Admin metadata edits write `updatedAt`/`updatedBy`; first-time fields
  (`language`/`tags`) appear after the next moderation touch or metadata edit.
