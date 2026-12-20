# Firestore Security Rules — arph0nx

Active rules file: [`/firestore.rules`](./firestore.rules) (deployed to `continual-kaleidoscope-hcf5x` / `ai-studio-11203a59-b2e1-437d-8c6c-0e630a416aeb`).

## Design Principles

1. **Default Deny:** First rule inside `match /databases/{database}/documents` denies all reads and writes unless explicitly matched below.
2. **Public Music Only:** `/tracks` allows anonymous/public `get` and `list` only when `moderationStatus == 'approved' && isMusicRelated == true`.
3. **No Self-Approval:** Verified non-admin users submitting a track are constrained to `moderationStatus == 'pending'`, `rightsStatus == 'unverified'`, `creatorPermission == 'unknown'`, `aiConfidence == 0`, and `playbackMode != 'native_audio'`.
4. **Trusted Admin RBAC:** `isAdmin()` requires `request.auth.token.email_verified == true` and either existence of `/admins/{request.auth.uid}` or the bootstrapped verified owner email (`killtoneizuku@gmail.com`). No client `isAdmin` boolean is ever trusted.
5. **PII Isolation:** Emails are stored strictly at `/users/{userId}/private/info`, accessible only to `isOwner(userId)` or `isAdmin()`.
6. **Validation Blueprints:** Every create/update validates strict key allowlists (`hasAll` + `hasOnly`), regex IDs/slugs, bounded string lengths, bounded arrays, and first-element array types.
7. **Temporal Integrity & Immutability:** Creation timestamps must equal `request.time`; update timestamps must equal `request.time`; ownership and creation fields are locked immutable.
8. **Append-Only Audit Logs:** `/adminLogs` disallows `update` and `delete` even for admins.

## Verification

- Static security lint (`@firebase/eslint-plugin-security-rules`): `npx eslint firestore.rules` exited with **0 errors**.
- Adversarial test specification (`Dirty Dozen` + positive baselines): [`/firestore.rules.test.ts`](./firestore.rules.test.ts) and [`/security_spec.md`](./security_spec.md).

## Recommendation Before Public Launch

Please review `firestore.rules` in the Firebase Console and run `firestore.rules.test.ts` against the Firebase Local Emulator Suite before opening the app broadly. Once custom claims or Firebase Admin SDK tooling are configured outside AI Studio Starter Tier, consider migrating the bootstrapped email fallback strictly to `/admins/{uid}` documents or verified custom claims.
