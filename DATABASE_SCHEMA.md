# Firestore Database Schema — arph0nx

Authoritative machine-readable blueprint: [`/firebase-blueprint.json`](./firebase-blueprint.json).

## Collections Overview

| Path | Access | Purpose |
| --- | --- | --- |
| `/users/{userId}` | Owner/Admin read; Admin list; Owner update preferences | Non-PII profile and listening preferences |
| `/users/{userId}/private/info` | Owner/Admin only | Isolated PII (`email`, `emailVerified`) |
| `/users/{userId}/favorites/{trackId}` | Owner/Admin | Scalable favorites subcollection (primary service path) |
| `/users/{userId}/listeningHistory/{entryId}` | Owner/Admin | Scalable listening history subcollection (primary service path) |
| `/tracks/{trackId}` | Public read if approved + music-related; Admin write; User pending create | Global music catalog |
| `/artists/{artistId}` | Public read if active; Admin write | Artists and edit creators |
| `/albums/{albumId}` | Public read if active; Admin write | Albums, EPs, compilations |
| `/genres/{genreId}` | Public read if active; Admin write | Dynamic extensible genre taxonomy |
| `/playlists/{playlistId}` | Public if `visibility == 'public'`; Owner/Admin otherwise | User playlists (`trackIds` capped at 100) |
| `/favorites/{favoriteId}` | Owner/Admin | Top-level owner-scoped favorites (supported & secured) |
| `/listeningHistory/{entryId}` | Owner/Admin | Top-level owner-scoped history (supported & secured) |
| `/providers/{providerId}` | Admin only | Music provider registry (no secrets) |
| `/ingestionJobs/{jobId}` | Admin only | Provider ingestion job metrics |
| `/moderationQueue/{itemId}` | Admin only | Human review queue for pending/low-confidence items |
| `/reports/{reportId}` | Reporter create (`status: 'open'`) & read own; Admin triage | Content/copyright/broken-link reports |
| `/systemSettings/{settingId}` | Admin only | Platform thresholds and feature flags |
| `/adminLogs/{logId}` | Admin create/read; immutable (no update/delete) | Audit log (reason + changeSummary optional since M6) |
| `/admins/{adminId}` | Owner/Admin `get`; zero client writes | Trusted RBAC allowlist |
| `/test/connection` | Public `get` only | Startup connectivity sentinel |

## Core Collection Fields

### `tracks/{trackId}`
`id`, `title`, `artistId`, `artistName`, `albumId`, `artworkUrl`, `durationSec?`, `genres[]` (max 8), `primaryGenre`, `subgenres[]` (max 8), `language`, `tags[]` (max 15), `contentType`, `sourceProvider`, `externalProviderId`, `originalSourceUrl` (`https://`), `attribution?`, `playbackMode`, `playbackReference`, `rightsStatus`, `creatorPermission`, `isMusicRelated` (bool), `moderationStatus`, `aiConfidence` (0..1), `submittedBy`, `createdAt`, `updatedAt`, `discoveredAt`, `lastVerifiedAt`.

Allowed `contentType`: `audio_track`, `official_music_video`, `music_visualizer`, `music_edit`, `anime_edit`, `automotive_drift_edit`, `cinematic_music_edit`.

### `genres/{genreId}`
`id` (slug), `name`, `slug`, `description`, `parentGenre`, `categoryImage`, `isFeatured`, `isActive`, `sortOrder?`, `createdAt`, `updatedAt`.

### `users/{userId}` + `/users/{userId}/private/info`
PII (`email`) is separated into `/users/{userId}/private/info` to satisfy Zero-Trust PII isolation.
Profile fields: `userId`, `displayName`, `profileImage`, `preferredGenres[]` (max 20), `preferredLanguages[]` (max 10), `accountCreatedAt`, `updatedAt`, `accountStatus`.

### `playlists/{playlistId}`
`playlistId`, `userId`, `title`, `description`, `artworkUrl`, `trackIds[]` (max 100), `visibility` (`public` | `private` | `unlisted`), `isFeatured?` (boolean, **admin-write only** — Milestone 6), `createdAt`, `updatedAt`.

## Milestone 6 Field Additions

### `reports/{reportId}` — `resolution?`
Optional string (1–500) written **only** by admin triage when a report is
resolved/dismissed (or when archiving a disputed track). Immutable core:
`reporterId`, `trackId`, `createdAt` remain pinned by rules. Categories now
include `duplicate` and `unauthorized_media`.

### `adminLogs/{logId}` — `reason?`, `changeSummary?`
Optional strings (1–500):
- `reason` — the human moderation reason (reject/flag/archive/resolution).
- `changeSummary` — previous → updated values, human readable
  (e.g. `"moderationStatus: pending → approved"`).
Base keys unchanged: `id`, `actorId`, `action`, `targetCollection`,
`targetId`, `summary`, `createdAt`. Append-only forever (no update/delete).

### `playlists/{playlistId}` — `isFeatured?`
Boolean curated flag. Owner updates **cannot** include it (owner
`affectedKeys` allow-list unchanged); only `isAdmin()` write paths may set it.
Absent = false.

### Stats / counters
No counter documents were added — the Overview uses Firestore aggregate
count queries (`getCountFromServer`) at read time (bounded, Spark-compatible).
