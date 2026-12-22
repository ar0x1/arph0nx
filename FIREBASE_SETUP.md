# Firebase Setup — arph0nx

## Provisioned Resources

Provisioned via Google AI Studio's native Firebase integration (`ProvisionFirebase` RPC) after explicit user approval:

- **Project ID:** `continual-kaleidoscope-hcf5x`
- **Firestore Edition:** Enterprise Edition (free tier / Spark limits)
- **Firestore Database ID:** `ai-studio-11203a59-b2e1-437d-8c6c-0e630a416aeb`
- **Auth Domain:** `continual-kaleidoscope-hcf5x.firebaseapp.com`
- **App ID:** `1:958223310232:web:7db974ee1fb9b7b8f05fed`
- **Config File:** `/firebase-applet-config.json`

> **Critical:** Always pass `firebaseConfig.firestoreDatabaseId` explicitly to `getFirestore(app, firebaseConfig.firestoreDatabaseId)`. Do **not** fall back to `(default)`.

## Deployed Artifacts

- **`firestore.rules`:** Linted with `@firebase/eslint-plugin-security-rules` (0 errors) and deployed via `DeployRules` RPC.
- **`firestore.indexes.json`:** Composite indexes declared for all catalog, genre, playlist, favorite, history, moderation, report, and ingestion queries. Deploy via Firebase CLI if running outside AI Studio: `firebase deploy --only firestore:indexes`.
- **`firebase-blueprint.json`:** Intermediate JSON Schema blueprint synchronized with `firestore.rules` and `src/services/validation.ts`.

## Authentication Providers

- **Google Sign-In:** Pre-configured by AI Studio (`signInWithPopup`).
- **Email & Password:** Client service methods (`signInWithEmail`, `registerWithEmail`, `resendVerificationEmail`) are implemented in `src/services/authService.ts`. To enable live Email/Password login, open **Firebase Console → Authentication → Sign-in method → Email/Password** and toggle it **Enabled**.

## Admin Access Setup

Security Rules check (Milestone 7 — allowlist only):
1. `request.auth.token.email_verified == true`
2. `/admins/{uid}` exists in Firestore.

There is **no email-based admin fallback** — it was removed in Milestone 7;
`/admins/{uid}` documents are the single source of administrator authority.
Client writes to `/admins/*` are strictly denied. Administrators are added
out-of-band via the Firebase Console (procedure in ADMIN_GUIDE.md §3).

## Provider Import Flow (Milestone 2) — no rules/schema changes

Discovery results from Audius/YouTube are **local-only** until an admin imports them:

1. Admin presses *Save to catalogue (pending)* on a provider card →
   `src/services/trackService.ts → importDiscoveredTrack()`.
2. Duplicate guard runs on the existing `(sourceProvider, externalProviderId)`
   composite index (declared in `firestore.indexes.json`).
3. The document is built by `buildPendingImportDoc()` — its keys match
   `firestore.rules → isValidTrack` exactly (`hasAll` + `hasOnly` allowlist),
   with `moderationStatus=pending` and the four server timestamps, written via
   the **admin RBAC branch** of the create rule.
4. Approve/reject uses the existing `adminUpdateTrackModeration()` flow and
   permissions. Nothing is auto-approved; no bulk imports.

`firestore.rules`, `firestore.indexes.json`, `firebase-blueprint.json`, and
`src/services/validation.ts` were **not modified** for Milestone 2.

## Discovery Engine Index (Milestone 3)

One **additive** composite index was declared for provider-filtered
catalogue queries (reviewed before implementation, documented in
`API_ARCHITECTURE.md` §3 and `ARENA_HANDOFF.md` §11):

- Collection `tracks`: `moderationStatus` ASC, `isMusicRelated` ASC,
  `sourceProvider` ASC, `createdAt` DESC

Deploy with the Firebase CLI: `firebase deploy --only firestore:indexes`.
No rules, blueprint, database ID, or existing index was modified.

## Verification Steps

1. Open **Settings → Firebase & Database** in the running app.
2. Click **Verify read/write** to execute a live server connectivity check, public catalog read, and (when signed in with a verified email) a create/read/delete round-trip on `/users/{uid}/favorites/diag-rw-check`.
3. Signed in as the verified admin, click **Seed starter catalog (23 genres + 7 refs)** to populate Firestore.
4. For production hardening, review `firestore.rules` and run emulator tests against `firestore.rules.test.ts`.
