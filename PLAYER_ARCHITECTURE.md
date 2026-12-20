# Player Architecture — arph0nx (Milestone 4)

The universal music player: one centralized state layer, provider-specific
playback adapters, a full queue system, and a responsive mini/expanded/mobile
experience — all on Firebase Spark (₹0), no AI, no paid services.

---

## 1. State layer — `src/player/playerContext.tsx`

A single React Context (`PlayerProvider`) owns ALL playback state and sits
above the views in `App.tsx`, so playback persists across internal navigation.
There is exactly **one shared `<audio>` element** and **one official YouTube
player instance** — never competing audio elements.

```
PlayerProvider
 ├─ <audio>            ← single native playback instance (Audius/archive)
 ├─ queue state        ← queue[], queueIndex, repeat, shuffle (pure logic in ./queueLogic.ts)
 ├─ YouTubeController  ← official IFrame API wrapper (./youtubePlayback.ts)
 └─ children (AppProvider → Shell → views)
```

### Exposed state

| Group | Fields |
| --- | --- |
| Track | `currentTrack`, `source` (where the queue came from) |
| Transport | `isPlaying`, `status` (`idle/loading/playing/paused/unsupported/error`), `errorMessage` |
| Timeline | `elapsed`, `duration` (driven by `<audio>` events OR the YT player poll) |
| Audio | `volume`, `muted`, `toggleMute` (persisted volume) |
| Queue | `queue`, `queueIndex` + ops (below) |
| Modes | `autoAdvance`, `repeatMode` (`off/queue/track`), `shufflePref` (all persisted) |
| Display | `expanded`, `autoExpand` (persisted), `embedActive`, `embedControllable` |

### Queue operations (all identity-preserving — same Track references)

| Op | Behavior |
| --- | --- |
| `playTrack(track, {queue, source})` | Play a track, optionally adopting a queue context |
| `playQueue(tracks, startIndex, source)` | Start a queue (shuffles first when `shufflePref` is on) |
| `addToQueue(track \| tracks)` | Append; if nothing is playing, the batch becomes the playable queue |
| `playNextInQueue(track)` | Insert directly after the current track |
| `removeFromQueue(index)` | Remove — **the currently playing track cannot be removed** (queue consistency) |
| `clearQueue()` | Clears upcoming; the current track keeps playing |
| `moveQueueItem(from, to)` | Reorder with automatic `queueIndex` correction |
| `shuffleQueueNow()` | Fisher–Yates over everything **except** the current index |
| `next` / `prev` | Manual step — always wraps within the queue |
| `endedNextIndex()` (pure) | Natural end: `repeat=track` → same index; `off` → stop at last; `queue` → wrap; gated by `autoAdvance` |

### Repeat / shuffle / preferences (localStorage — device-level)

- `arph0nx.volume`, `arph0nx.autoAdvance`, `arph0nx.repeatMode`,
  `arph0nx.shufflePref`, `arph0nx.autoExpand`
- Account-level preferences stay in Firestore (profile) — nothing new added;
  all player prefs are intentionally local and non-sensitive (§10).

### Keyboard controls (accessible transport)

| Key | Action |
| --- | --- |
| `Space` | Play / pause (ignored while focus is on a button/link/input) |
| `←` / `→` | Seek −5 s / +5 s (when a timeline exists) |
| `↑` / `↓` | Volume ±5 % |
| `M` | Mute / unmute |
| `N` / `P` | Next / previous track |
| `Esc` | Minimize the expanded player (queue flyout has its own Esc) |

## 2. Provider playback adapters

### Audius — `src/player/audiusPlayback.ts` (native audio)

- `resolveAudiusStream(track)` is a **pure gate**: provider must be Audius,
  `playbackMode = native_audio`, https stream reference, and the rights
  combination must pass `isEligibleForNativePlayback` (licensed/authorized/CC
  × granted/not-required). Anything else returns an honest reason string.
- The resolved URL is the official API endpoint
  (`{host}/v1/tracks/{id}/stream?app_name=arph0nx`) fetched directly by the
  `<audio>` element at play time. **Nothing is downloaded, mirrored, or
  permanently hosted; temporary URLs are never persisted** — the reference is
  re-resolved from the catalogue on every play.
- Error recovery: one transparent retry per track (`shouldRetryStream`) on a
  transient stream failure, then an honest error + queue recovery.
- Project-owned archive assets (demo entries) bypass the Audius adapter and
  play their root-relative source directly.

### YouTube — `src/player/youtubePlayback.ts` (official embed)

- **Primary:** the official YouTube IFrame Player API
  (`https://www.youtube.com/iframe_api`) — real `playVideo/pauseVideo/seekTo/
  setVolume/mute`, duration, and state events, all through YouTube's own
  player. Autoplay is only ever requested from a user gesture; if the browser
  or YouTube blocks it, the UI shows an honest paused state with a message
  after 2.5 s instead of forcing playback.
- **Fallback:** if the API cannot load (offline/blocked), the adapter mounts
  the official `youtube-nocookie.com` embed iframe and reports
  `embedControllable === false` — the UI then disables seek/volume for that
  track (honest: "Timeline follows the official player") rather than faking
  controls. Pause in fallback mode unmounts the iframe (a stop, honestly).
- Error codes 2/5/100/101/150 map to human-readable messages; recoverable
  failures flow into the same queue-skip logic as native errors.
- **Compliance:** no audio extraction, no ad bypass, no downloads — the
  visible official player is preserved, including its own controls and ads.

### Unsupported / external / unavailable states

`playbackSupport(track)` classifies every track **before** playback is
attempted; `unsupported` and `external_link` states show explicit messages
("No authorized in-app stream — open the original source instead"). The UI
never claims a track is playable without a resolved eligible source.

## 3. Queue failure recovery

- `attemptedRef` marks every track id tried in the current playback session.
- On `unsupported` or unrecoverable `error` (native or YouTube), if
  auto-advance is on, the player skips to the **next unattempted** track and
  leaves a visible reason ("… — skipped to the next track"). When everything
  has been tried, the honest error stays on screen — no infinite skip loops.
- Mixed queues (any genre, any provider, archive + Audius + YouTube) are
  supported; each track runs through its own adapter on start.

## 4. UI components

| Component | Role |
| --- | --- |
| `GlobalPlayerBar.tsx` | Persistent mini player: artwork, title/artist, status line, seekable progress (native + controllable embed), transport, volume/mute, favorite, queue flyout, expand button — responsive, compact mobile utilities |
| `ExpandedPlayer.tsx` | Full-screen overlay (`role="dialog"`): large artwork or docked embed stage, metadata + badges, timeline, transport with shuffle/repeat, volume, favorite, add-to-playlist, open source, queue panel, provider attribution. Scroll-locked; `Esc` minimizes |
| `YouTubeStage.tsx` | The single mount point for official YouTube playback — docks bottom-right in mini mode, top-center hero in expanded mode (the overlay's 68 px header + spacer align to it). The controller is never duplicated |
| `QueueList.tsx` | Shared upcoming list (mini flyout + expanded): play, move up/down, remove (not the current track), shuffle, clear |

Mobile: the expanded player is a full-screen touch experience (≥40 px
targets); the mini bar keeps thumb-reachable favorite/queue/expand buttons.

## 5. Reliability rules

- **Single active instance:** switching tracks stops the previous source
  first (`stopCurrent`); the YT controller destroys itself before remounting;
  `YouTubeController.mount` is keyed by (host, videoId) with cancellation so a
  stale async API load can never attach a second player.
- **Listener cleanup:** all `<audio>` listeners, keyboard handlers, poll
  intervals, and body-scroll locks are released on unmount/change.
- **Duplicate playback prevention:** same-track `playTrack` toggles instead
  of restarting; loading status blocks double-starts.
- **Queue consistency:** index corrections happen inside every mutation
  (`moveItemFrom`), the current track cannot be removed, and clears keep the
  playing track alive.
- **Network failures:** native stream → one retry → skip/recover; YT API
  load failure → official embed fallback; all states surfaced honestly.

## 6. Known limitations

- Seek/volume are unavailable for the **fallback** (no-API) YouTube iframe —
  the official player's own controls remain visible and usable.
- YouTube "seek" granularity follows the official player (`seekTo` with
  allowSeekAhead).
- Repeat/shuffle/volume preferences are per-device (localStorage) by design —
  no Firestore writes for non-sensitive prefs (zero-cost rule).
- jsdom smoke tests stub media playback; real Audius/YouTube playback must be
  verified in a browser (YouTube additionally needs a Data API key for
  catalogue search, not for embeds).
