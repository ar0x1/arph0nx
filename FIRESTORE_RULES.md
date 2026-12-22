# Firestore Security Rules — arph0nx

Active rules file: [`/firestore.rules`](./firestore.rules) (deployed to `continual-kaleidoscope-hcf5x` / `ai-studio-11203a59-b2e1-437d-8c6c-0e630a416aeb`).

## Design Principles

1. **Default Deny:** First rule inside `match /databases/{database}/documents` denies all reads and writes unless explicitly matched below.
2. **Public Music Only:** `/tracks` allows anonymous/public `get` and `list` only when `moderationStatus == 'approved' && isMusicRelated == true`.
3. **No Self-Approval:** Verified non-admin users submitting a track are constrained to `moderationStatus == 'pending'`, `rightsStatus == 'unverified'`, `creatorPermission == 'unknown'`, `aiConfidence == 0`, and `playbackMode != 'native_audio'`.
4. **Trusted Admin RBAC (Milestone 7):** `isAdmin()` requires `request.auth.token.email_verified == true` **and** existence of `/admins/{request.auth.uid}`. There is **no email-based admin fallback** — it was removed in Milestone 7 and must never return (an automated test scans for it). No client `isAdmin` boolean is ever trusted.
5. **PII Isolation:** Emails are stored strictly at `/users/{userId}/private/info`, accessible only to `isOwner(userId)` or `isAdmin()`.
6. **Validation Blueprints:** Every create/update validates strict key allowlists (`hasAll` + `hasOnly`), regex IDs/slugs, bounded string lengths, bounded arrays, and first-element array types.
7. **Temporal Integrity & Immutability:** Creation timestamps must equal `request.time`; update timestamps must equal `request.time`; ownership and creation fields are locked immutable.
8. **Append-Only Audit Logs:** `/adminLogs` disallows `update` and `delete` even for admins.

## Verification

- Static security lint (`@firebase/eslint-plugin-security-rules`): `npx eslint firestore.rules` exited with **0 errors**.
- Adversarial test specification (`Dirty Dozen` + positive baselines): [`/firestore.rules.test.ts`](./firestore.rules.test.ts) and [`/security_spec.md`](./security_spec.md).

## Recommendation Before Public Launch

Please review `firestore.rules` in the Firebase Console and run
`firestore.rules.test.ts` against the Firebase Local Emulator Suite before
opening the app broadly. (The bootstrapped email fallback mentioned in older
notes was **removed in Milestone 7** — `/admins/{uid}` documents are the
sole admin authority.) Remember the app also depends on **redeploying the
Milestone 6 rules additions** (`report.resolution`,
`adminLogs.reason/changeSummary`, `playlist.isFeatured`); until then those
fields fall back to documented degraded behaviour.

## Milestone 6 Changes (Admin Control Center)

Four **additive, admin-scoped** field changes — no permission was widened for
regular users; every affected write path still requires `isAdmin()` (or
remains owner-locked):

| Validator / rule | Change | Why |
| --- | --- | --- |
| `isValidReport` | `resolution` optional string ≤500 added to `hasOnly`; category enum += `duplicate`, `unauthorized_media` | Document report outcomes (§10) and the full report taxonomy |
| reports `update` | `affectedKeys().hasOnly(['status','resolution','updatedAt'])` (was `['status','updatedAt']`) | Admins may attach a resolution when triaging; reporters still cannot update at all |
| `isValidAdminLog` | `reason`, `changeSummary` optional strings ≤500 added to `hasOnly` | Audit entries record the required reason and previous→new values (§13) |
| `isValidPlaylist` | `isFeatured` optional boolean added to `hasOnly` | Admin-curated featured playlists (§9). The **owner** update branch keeps its original key list, so owners can never self-feature |

Compatibility: the client degrades gracefully — report resolutions and audit
context fall back to status-only / base payloads when the deployed rules
predate these fields. The `isFeatured` write surfaces an honest error until
rules are redeployed (no silent failure).

**Deploying:** copy `firestore.rules` to the Firebase Console (or
`firebase deploy --only firestore:rules`) — this is a manual, authorized
step; nothing deploys itself.

Also added: 8 new cases in `firestore.rules.test.ts` (M6-01…M6-04
adversarial, OK-06…OK-09 positive) covering feature-flag abuse, forged
categories, reporter self-triage, forged audit logs, and the new allowed
admin writes.
