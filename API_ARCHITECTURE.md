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
| Audius Open API | `planned` | Native playback only after per-track rights/CC verification |
| YouTube Data API v3 | `awaiting_credentials` | Requires server-side `YOUTUBE_DATA_API_KEY`; embed-only |
| SoundCloud API | `awaiting_credentials` | Requires approved SoundCloud partner credentials |

### Strict Compliance Rules

- Never scrape restricted endpoints or bypass advertisements.
- Never collect user browser cookies or extract unauthorized audio files.
- Never expose provider API keys to the Vite client bundle (use server-side `/api/*` proxy routes).
- Native audio playback requires `isEligibleForNativePlayback()` to pass (`authorized`/`licensed`/`creative_commons` AND `granted`/`not_required`).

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
