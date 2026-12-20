# Provider Setup — arph0nx (Audius + YouTube Data API v3)

Zero-budget (₹0) music discovery integrations. Nothing here requires Firebase
Blaze, Cloud Functions, paid APIs, or a credit card.

| Provider | Cost | Credential | Status when unconfigured |
| --- | --- | --- | --- |
| **Audius** (read-only) | Free, unlimited-ish | **None required** | Works out of the box |
| **YouTube Data API v3** | Free quota (default 10,000 units/day) | `VITE_YOUTUBE_DATA_API_KEY` (browser key, HTTP-referrer restricted) | Disconnected state with setup instructions — no fabricated results |
| SoundCloud | — | Partner credentials (not available) | Disabled — explained below |

---

## 1. Audius (no key needed)

Audius read-only endpoints work without any credentials:

- Base URL: `https://api.audius.co/v1`
- App identifier: `app_name=arph0nx` (a public label, not a secret)
- Used endpoints: `/tracks/search`, `/tracks/trending`, `/users/search`,
  `/users/{id}`, `/users/{id}/tracks`, `/tracks/{id}/stream`

**Playback** uses the official `/v1/tracks/{id}/stream` endpoint. Audio streams
directly from Audius — arph0nx never downloads, re-encodes, or re-hosts any
audio. Tracks where Audius reports `is_streamable=false` fall back to an
honest "open on Audius" external link instead of a fake player.

**Optional free API keys** (higher rate limits) are available at
<https://api.audius.co/plans>. arph0nx deliberately does **not** embed secret
Bearer tokens in frontend code, so no key is used by default. If you later add
one, keep it server-side or use an Audius-issued *app* key that is safe for
public clients — never commit a secret.

**Rate limits:** anonymous read access is rate-limited by IP. The app treats
HTTP 429 as an honest "Audius rate limit reached — retry shortly" state and
records it in the provider dashboard.

**Override (optional):** `VITE_AUDIUS_API_BASE`, `VITE_AUDIUS_APP_NAME` in
`.env.local` (see `.env.example`).

---

## 2. YouTube Data API v3

### 2.1 Create the key (~5 minutes, free)

1. Go to <https://console.cloud.google.com/> and create/select a project
   (no billing account needed for the free quota).
2. **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create Credentials → API key**.
4. **Restrict the key** (required — an unrestricted key must never be used):
   - **API restrictions:** allow only *YouTube Data API v3*.
   - **Application restrictions:** *HTTP referrers* and add:
     - `http://localhost:3000/*` (local dev)
     - your deployed preview/domain, e.g.
       `https://3000-*.e2b.app/*` and your production origin.
5. Copy the key into `.env.local`:

   ```bash
   VITE_YOUTUBE_DATA_API_KEY=AIza...your-key...
   ```

6. Restart the dev server (`npm run dev`). The Admin → Providers dashboard
   should flip YouTube to **Configured**; Settings → Providers shows the same
   status in compact form.

`.env.local` is gitignored. Only a *referrer-restricted* key may live in the
frontend bundle — Google designed browser keys for this pattern. Never commit
an unrestricted key; never put keys in code, URLs you share, or screenshots.

### 2.2 Why a browser key instead of a server proxy?

`API_ARCHITECTURE.md` originally required server-side `/api/*` proxy routes.
Milestone 2 deviates deliberately: this project runs on **Firebase Spark only
(₹0, permanent)** — no Cloud Functions, no paid compute. Google explicitly
supports referrer-restricted browser keys for static/SPA clients, and all
quota accounting, caching, and abuse guards are implemented client-side
(see §3). This is the zero-cost alternative; a server proxy would require
Blaze and is therefore out of scope forever under the budget rule.

### 2.3 Quota accounting

| Operation | Google cost |
| --- | --- |
| `search.list` (discovery/search) | **100 units** |
| `videos.list` / `channels.list` (metadata) | 1 unit |

- Google default: **10,000 units/day** per project (resets midnight Pacific).
- arph0nx self-cap: **5,000 units/day** (`YT_DAILY_CAP` in
  `src/providers/providerStatus.ts`) so usage never eats the whole project
  quota. The counter is stored locally per browser.
- Every search reserves its units **before** the request fires; when the cap
  would be exceeded the UI shows "quota exhausted until midnight Pacific"
  instead of making doomed requests.
- Results are cached for **20 minutes** — navigating back and forth does not
  re-spend quota. The Search view only queries YouTube after you press
  **Search YouTube** (explicit opt-in).
- Admin → Providers shows a live quota bar (used / cap).

### 2.4 Playback rules (hard requirements)

- Playback is **only** the official YouTube embedded player
  (`youtube-nocookie` iframe via `EmbedPreview` / `GlobalPlayerBar`).
- **Ads are never bypassed**, videos are never muted-around-ads, and no
  unofficial `youtubei`/scraping/cookie/media-extraction endpoints are used.
- No audio is downloaded, converted, or re-hosted.
- Search requests always use `type=video`, `videoCategoryId=10` (Music),
  `safeSearch=strict` — plus deterministic content rules that reject obvious
  non-music (gaming/vlogs/tutorials/podcasts/news) and flag uncertain items
  as "needs review".

### 2.5 Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "YouTube not configured" in the UI | No key in `.env.local` | §2.1 |
| `API key not valid` / `keyInvalid` | Wrong or revoked key | Re-copy key, check restrictions |
| `403 referer blocked` / `forbidden` | Referrer restriction too narrow | Add the exact origin you're browsing from (§2.1 step 4) |
| `API has not been used` | API not enabled for the project | Enable YouTube Data API v3 (§2.1 step 2) |
| `Daily Limit Exceeded` / quota bar full | Google daily quota | Wait for midnight PT, or raise quota (free form) |
| "quota exhausted until midnight" (app cap) | Self-cap reached | Wait for reset; check Admin → Providers |
| Nothing plays | Video is embed-restricted by its owner | Honest "open on YouTube" link — by design |

---

## 3. Environment variable reference

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `VITE_YOUTUBE_DATA_API_KEY` | For YouTube only | — | Referrer-restricted browser key |
| `VITE_AUDIUS_API_BASE` | No | `https://api.audius.co` | Self-hosted gateway override |
| `VITE_AUDIUS_APP_NAME` | No | `arph0nx` | Public app label sent with requests |

Copy `.env.example` → `.env.local`. Both are gitignored; CI builds pass with
an empty YouTube key (disconnected state).

---

## 4. How results become catalogue entries

1. Provider sections (Discover, Phonk Universe, Search, Music Edits) show
   **live, local-only** result cards with source badges (Audius/YouTube) and
   original-source links. They are *not* catalogue entries.
2. An **admin** presses *Save to catalogue (pending)* on a card — this runs
   `trackService.importDiscoveredTrack()`, which:
   - checks the `(sourceProvider, externalProviderId)` duplicate index,
   - builds a document that exactly satisfies `firestore.rules`
     `isValidTrack` (no schema/rules changes),
   - writes it with `moderationStatus=pending` under the admin RBAC branch.
3. The entry then flows through the **existing** approve/reject moderation in
   Admin → Catalogue. Nothing is ever auto-approved or bulk-imported.
4. Favourites/playlists/history refuse discovery ids until the item is a real
   catalogue entry.

---

## 5. Provider status & testing

- **Dashboard:** Admin → Providers (full: connection, last success/error,
  functionality, quota bar, manual *Test connection*) and Settings → Providers
  (compact). No credential values are ever displayed.
- **Offline tests:** `npm run test:providers` — 114 deterministic assertions
  covering search/normalization for both providers, duplicate detection,
  genre mapping, non-music filtering, failure/rate/quota handling, pending
  import shape, admin permission gate, and playback source selection. No
  network, no quota.

---

## 6. Disabled providers

**SoundCloud** stays `awaiting_credentials`: a working integration needs
approved SoundCloud API partner credentials (not available under the ₹0
rule). The adapter slot exists in the registry; it is disabled rather than
faked, and no paid upgrade will be adopted under the permanent zero-budget
constraint.
