# arph0nx Security Specification (Phase 0 — Payload-First TDD)

## 1. Core Data Invariants

1. **Default Deny**: No path outside explicit match blocks is readable or writable.
2. **Public Music Isolation**: Public (`unauthenticated` or standard user) reads of `/tracks/{trackId}` are permitted **only** when `moderationStatus == 'approved' && isMusicRelated == true`. Pending, flagged, rejected, archived, and non-music entries are hidden from public reads and queries.
3. **No Self-Approval**: Non-admin users submitting a track can create it **only** with `moderationStatus == 'pending'`, `rightsStatus == 'unverified'`, `creatorPermission == 'unknown'`, `submittedBy == request.auth.uid`. Non-admins cannot update tracks or moderation queue documents.
4. **No Role Self-Escalation** *(updated in Milestone 7)*: Administrator access is derived exclusively from `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` (plus the global `email_verified` requirement). The former verified-owner-email fallback was **removed** — no email can grant admin. Client writes to `/admins/*` are unconditionally denied.
5. **PII Isolation**: User email addresses live strictly in `/users/{userId}/private/info` and are readable/writable only by `isOwner(userId)` or `isAdmin()`. Profile docs at `/users/{userId}` never store email or arbitrary role flags.
6. **Verified Identity for Writes**: All user writes require `request.auth != null && request.auth.token.email_verified == true`.
7. **Owner-Scoped Queries**: Every `allow list` on user-owned collections (`/playlists`, `/favorites`, `/listeningHistory`, `/reports`) enforces `resource.data.userId == request.auth.uid` (or `reporterId == request.auth.uid`, or `visibility == 'public'` for playlists).
8. **Temporal Integrity & Immutability**: `createdAt`, `accountCreatedAt`, `playedAt`, `userId`, `submittedBy`, `reporterId`, and `actorId` are strictly validated on create against `request.time` / `request.auth.uid` and locked immutable on update.
9. **Append-Only Audit Logs**: `/adminLogs/{logId}` allows admin create/read only; updates and deletes are unconditionally denied.
10. **Strict Bounded Strings & Arrays**: Every ID matches `^[a-zA-Z0-9_\-]+$` (length `<= 128`), slugs match `^[a-z0-9\-]+$`, every string enforces `.size()` limits, and every array enforces `.size() <= MAX` plus first-element type checks when non-empty.

## 2. The "Dirty Dozen" Attack Payloads

1. **Self-Admin Role Injection** (`CREATE /users/u1`): `{ userId: "u1", displayName: "Eve", role: "admin", isAdmin: true, ... }` → **DENY** (`hasOnly` rejects shadow keys `role`, `isAdmin`).
2. **Self-Approval Track Creation** (`CREATE /tracks/t1` by non-admin): `{ ..., moderationStatus: "approved", rightsStatus: "authorized", isMusicRelated: true }` → **DENY** (non-admins forced to `pending` + `unverified`).
3. **Spoofed Admin Email** (`READ /systemSettings/global` with any `email` in the token and `email_verified: true`) → **DENY** (Milestone 7: `isAdmin()` reads only the `/admins/{uid}` document — emails are irrelevant to authorization).
4. **Cross-User PII Read** (`GET /users/victim/private/info` by `attacker`) → **DENY** (owner/admin only).
5. **Cross-User Playlist Hijack** (`UPDATE /playlists/p1` by `attacker` changing `userId` to `"attacker"`) → **DENY** (owner check + immutable `userId`).
6. **Non-Music Content Leak** (`GET /tracks/vlog1` by anonymous where `isMusicRelated: false`) → **DENY** (`isMusicRelated == true` enforced on read/list).
7. **Shadow Field Injection on Profile Update** (`UPDATE /users/u1` adding `accountStatus: "active"` or `credits: 9999`) → **DENY** (`affectedKeys().hasOnly(['displayName', 'profileImage', 'preferredGenres', 'preferredLanguages', 'updatedAt'])`).
8. **Backdated Timestamp Spoofing** (`CREATE /reports/r1` with `createdAt: "2020-01-01T00:00:00Z"`) → **DENY** (`incoming().createdAt == request.time`).
9. **ID Poisoning Attack** (`GET /tracks/` + 200-char ID or ID with `$`/`!`) → **DENY** (`isValidId` regex + length cap).
10. **Array Exhaustion Attack** (`UPDATE /playlists/p1` with `trackIds` array of 500 elements) → **DENY** (`trackIds.size() <= 100`).
11. **Admin Audit Log Tampering** (`DELETE /adminLogs/log1` or `UPDATE /adminLogs/log1` even by admin) → **DENY** (append-only `allow update, delete: if false`).
12. **Report Status Forgery** (`CREATE /reports/r1` by user with `status: "resolved"` or `reporterId: "otherUser"`) → **DENY** (forced `status == 'open'` and `reporterId == request.auth.uid`).

## 3. Verification Matrix

See `/firestore.rules.test.ts` for executable security rules assertions aligned with the Firebase Rules Unit Testing library (`@firebase/rules-unit-testing`). Note: live emulator tests require the Firebase Emulator Suite locally; ESLint static security analysis is executed via `@firebase/eslint-plugin-security-rules`.
