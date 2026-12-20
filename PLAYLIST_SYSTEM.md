# Playlist System — arph0nx (Milestone 4)

Playlists, favorites, and listening history on the existing Firestore
architecture — same collections, same schemas, same security rules.
**No schema changes, no rules changes, no Cloud Functions (Spark / ₹0).**

---

## 1. Playlists (`src/services/playlistService.ts`)

### Schema (unchanged)

`playlists/{playlistId}` — `playlistId, userId, title, description,
artworkUrl, trackIds (≤100), visibility (private|unlisted|public),
createdAt, updatedAt`. Ownership is enforced by Firestore security rules;
the client never bypasses them.

### Supported operations

| Operation | Function | Notes |
| --- | --- | --- |
| Create | `createPlaylist(userId, {title, description, visibility})` | `pl-<ts>-<rand>` id, server timestamps |
| Rename / edit | `updatePlaylistMetadata(id, {title, description, visibility, artworkUrl})` | Edit form in Library → Playlists → details |
| Delete | `deletePlaylist(id)` | Confirm dialog |
| Add track | `addTrackToPlaylist(id, trackId)` | Deduplicates by id, enforces the 100-track cap |
| Remove track | `removeTrackFromPlaylist(id, trackId)` | `arrayRemove` |
| **Reorder** | `reorderPlaylistTracks(id, trackIds)` *(new)* | Validates + dedupes ids, writes the full ordered array to the existing `trackIds` field — **no schema/rules change** |
| List (own) | `listUserPlaylists(userId)` | Cursor-bounded (≤50) |
| List (public) | `listPublicPlaylists()` | For browsing |

### UI (Library → Playlists)

- Create form: title, description, visibility (private/unlisted/public).
- Playlist details: track list with artwork, **Play all**, **Add to queue**,
  **Edit** (rename/description/visibility form), **Delete**.
- Manage-tracks rows: position number, **move up / move down**
  (server-persisted reorder with optimistic refresh), remove.
- Play entire playlist → `player.playQueue(tracks, 0, "Playlist · title")`
  (honors the shuffle preference on load); Add to queue → `player.addToQueue`.

Guests see the Library sign-in prompt — playlist writes require an
authenticated, email-verified user (existing rules).

## 2. Favorites (`src/services/favoriteService.ts`)

Subcollection `users/{uid}/favorites/{trackId}` — the track id **is** the
document id, so duplicate favorite records are impossible (setDoc is
idempotent; the UI toggles from the loaded set).

| Feature | Where |
| --- | --- |
| Favorite / unfavorite | Heart on TrackCard, TrackList, mini bar, expanded player |
| View favorites | Library → Saved (resolved to full catalogue records) |
| Play favorites | "Play favorites" button (queue = resolved favorites) |
| Add favorites to queue | "Add all to queue" + per-row queue buttons |
| Add favorites to a playlist | Per-row + button → existing `AddToPlaylistModal` |
| Guest prompts | Any heart click while signed out opens the auth modal with a sign-in prompt; unverified emails get a verify prompt; demo/discovery entries explain honestly why they can't be saved |

Favorites never touch the catalogue — they are per-user documents only.

## 3. Listening history (`src/services/historyService.ts` + `historyPolicy.ts`)

Subcollection `users/{uid}/listeningHistory/{entryId}` — records `trackId`,
title/artist/genre snapshot, `sourceProvider`, `progressSec`, `completed`,
`playedAt`.

### Write thresholds (free-tier safety)

`src/services/historyPolicy.ts` is pure and unit-tested. Per track play the
maximum is **3 Firestore writes**:

1. **Start** — one record when the track first reaches `playing`
   (slot reserved synchronously so fast skips can't double-log).
2. **Progress** — at most one update, only after ≥ 20 s of additional
   playback (`PROGRESS_WRITE_AFTER_SEC`).
3. **Completion** — one update when ≥ 90 % of a known-duration track has
   played (`COMPLETE_AT_RATIO`), or when it ends.

No write ever happens on a raw `timeupdate` tick. Demo and local discovery
entries are never written. Rules require verified emails (existing).

### UI (Library → History)

- Recently played list with artist/genre/provider, **Completed** /
  **Ns in** badges.
- **Play again** per entry (resolves the track from the catalogue, honest
  message if it was removed).
- **Remove** individual entries (`deleteHistoryEntry`).
- **Clear history** (`clearListeningHistory`, new — bounded delete of the
  most recent 100 entries per pass, confirm dialog).

## 4. Verification

- `npm run test:player` — queue/repeat/shuffle, playlist-order contract
  (via queue logic + reorder validation), history thresholds (3-write cap),
  guest-facing rights gates — **116 assertions, offline**.
- `npm run test:providers` — 228 assertions (unchanged M2/M3 coverage).
- `node scripts/smoke.mjs` — runtime render incl. play → bar → expand →
  minimize (20 checks).
- `npx eslint firestore.rules` — rules untouched (0 errors).

## 5. Known limitations

- Manage rows show resolved tracks; reorder swaps ids inside the full
  `trackIds` array by id, so entries that no longer resolve keep their
  relative positions and reappear if they become resolvable again.
- History "clear" removes the most recent 100 entries per pass (bounded
  reads, free-tier rule).
- Favorites/history/playlists are per-user Firestore data — guests can play
  and discover but keep nothing between devices until they sign in.
