# Admin Guide — Control Center Operations (Milestone 6)

The arph0nx Admin Control Center is a single gated view (`AdminView`, reached
from the sidebar when authorized) with eleven sections. Everything runs on the
existing Firebase Spark project — **no Cloud Functions, no billing, no paid
APIs, no AI**.

---

## 1. Administrator provisioning

### How authorization actually works

There is **no client-trusted `isAdmin` boolean**. Two server-side signals
gate every admin read/write in `firestore.rules`:

```
isAdmin() = isVerified() && (
  exists(/admins/{request.auth.uid})            // allowlist doc, Console-managed
  || request.auth.token.email == 'killtoneizuku@gmail.com'   // bootstrapped owner
)
```

1. **Bootstrapped owner** — the email `killtoneizuku@gmail.com` is hardcoded
   in `firestore.rules` (`isAdmin()`) and mirrored in
   `src/services/firebase.ts` (`BOOTSTRAPPED_ADMIN_EMAIL`) for UI visibility.
   The account must be **email-verified**; rules read the verified token, not
   anything the client sends.
2. **Allowlist document** — `/admins/{uid}` exists → that user is an admin.
   **Zero client writes** are possible (`allow create/update/delete: if false`),
   so no user can ever grant themselves admin.

The frontend `app.isAdmin` (owner email OR own `/admins/{uid}` doc) only
controls *visibility* of the console; it is never authorization.

### Manual Console procedure (required — no Cloud Functions allowed)

To grant a second administrator:

1. Sign in to the Firebase Console → **Authentication** → find the user's
   **UID** (create the account first if needed; enable Google or
   Email/Password under Sign-in method).
2. Go to **Firestore Database** → collection `admins` → **Add document**.
3. Document ID = the user's **UID** exactly.
4. Add fields (all optional; an empty document is enough):
   - `grantedBy`: `"console"` (string)
   - `grantedAt`: timestamp
   - `note`: `"full admin"` (string)
5. Save. The user must sign out/in (or refresh) to see the console.

To **revoke**: delete the document (owner email remains admin regardless).

To change the bootstrapped owner email: edit BOTH `firestore.rules`
(`isAdmin()`) and `src/services/firebase.ts` (`BOOTSTRAPPED_ADMIN_EMAIL`),
then redeploy rules — see FIRESTORE_RULES.md.

---

## 2. The eleven sections

| # | Section | What it does |
| --- | --- | --- |
| 1 | **Overview** | Exact Firestore aggregate counts (approved/pending/rejected/flagged/archived tracks, artists, active genres, public playlists, open reports), provider adapter status, recent audit entries. Unknown counts show "—" — never invented. |
| 2 | **Music Catalogue** | Paginated browse of approved/pending/flagged/rejected/archived tracks; search; filter by genre, language, provider; edit title/artist/genre/language/tags/content type/**artwork URL**; approve/reject/archive; playback-reference verification; duplicate scan. Prefer **Archive** over delete. |
| 3 | **Pending Submissions** | Full submission metadata (artwork, source URL, provider, rights, submitter, date). Approve (music-only gate), Reject **with required reason**, Flag **with required reason**, Correct metadata (stays pending). |
| 4 | **Content Moderation** | Human review queue enriched with track metadata. Approve / Reject (reason required) / Flag (reason required → `in_review` + FLAGGED note). No automated decisions; legacy `aiConfidence` is display-only. |
| 5 | **Artists** | Create (duplicate names refused), edit name/bio/genres/profile image, view associated tracks, activate/deactivate. Artists with tracks cannot be deleted — deactivate instead. |
| 6 | **Genres** | One-click suggested taxonomy, create/edit subgenres (parent slug), description, featured flag, display order, artwork URL, activate/deactivate. **Safe delete**: referenced genres or genres with children are deactivated instead of deleted. All music genres supported — Phonk is flagship, never a restriction. |
| 7 | **Playlists** | List public/all playlists, **Feature** (admin-only `isFeatured` flag — owners cannot set it), edit official title/description, **Archive** (visibility→private, data preserved, reason required for private user playlists). Never deletes playlists. |
| 8 | **User Reports** | Triage filed reports with a **required resolution note** for resolved/dismissed; **Archive disputed track** (rights action — disables public playback locally while under review). See RIGHTS_MANAGEMENT.md. |
| 9 | **Providers** | Live Audius/YouTube connection tests, adapter registry, quota display, per-provider Enable/Disable (catalogue records always preserved). Credentials are never shown; config presence is never claimed as a connection. |
| 10 | **Activity Logs** | Read-only table of `/adminLogs` — time, admin UID, action, target, summary, reason, previous→new values. Append-only: rules make update/delete impossible for everyone, including admins. |
| 11 | **System Settings** | Connection diagnostics, catalogue status, Firestore verification run, platform toggles (`allowUserSubmissions`, `maintenanceMode`). AI thresholds are legacy Phase-0 knobs, read-only — **no AI runs anywhere**. |

---

## 3. Permission boundaries

- Every admin read/write goes through `src/services/*` (never direct Firestore
  in components) and is re-validated by `firestore.rules` server-side:
  - Admin-only collections: `admins` (read own/all, zero writes),
    `moderationQueue`, `reports` (triage), `providers`, `systemSettings`,
    `adminLogs` (create/read only), `ingestionJobs`.
  - Track/genre/artist/playlist writes require `isAdmin()` AND pass the
    blueprint validators (`isValidTrack`, `isValidGenre`, …) with immutable
    fields pinned (ids, `submittedBy`, `createdAt`, …).
- **Private user data stays private**: `users/{uid}` is owner-or-admin read;
  favorites/history subcollections are owner-only for writes; admins never
  read another user's history through this console (it is not exposed anywhere
  in the UI).
- Users cannot modify other users' playlists or history — rules pin
  `userId`/owner on every update.
- Audit logging is best-effort: a failed log write never blocks the action
  itself, and payloads degrade to the pre-Milestone-6 schema if the deployed
  rules predate the optional fields.

## 4. Free-tier (Spark) performance

- Aggregate counts use `getCountFromServer` (standard Firestore, no tier
  upgrade); every list is bounded (≤50 docs) with `limit()` and read once —
  **no real-time listeners** in the admin console.
- Pagination on the catalogue (cursor, 30/page); queue/report/log loads are
  capped at 30; provider/settings loads at 10–20.
- No bulk writes: every action is a single-document update; the only
  multi-read paths are ≤30 doc lookups for queue/report enrichment.
- No paid analytics, scheduled functions, or storage.

## 5. Verification (Milestone 6)

- `npm run lint` · `npm run build` · `npx eslint firestore.rules`
- `npm test` → providers + player + recommendations + **admin (73 assertions)**
- `node scripts/smoke.mjs` → guest views (admin console stays hidden for
  unauthorized users — verified by the access-gate assertions)
