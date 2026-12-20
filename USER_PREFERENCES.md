# User Preferences — What Is Stored Where (Milestone 5)

arph0nx keeps discovery preferences minimal, editable and split by storage
cost. Nothing here uses paid infrastructure (Firebase Spark only) and
**no security rules were changed**.

## 1. Account preferences (Firestore — syncs across devices)

Stored on `users/{uid}` via `src/services/userService.ts`
(`updateUserProfile`). These are the fields the existing `firestore.rules`
already allow-list for updates — no rules change was made:

| Field | Cap | UI |
| --- | --- | --- |
| `preferredGenres` | ≤20 (validation `PREFERRED_GENRES_MAX`) | Settings → Genre preferences; Onboarding |
| `preferredLanguages` | ≤10 (validation `PREFERRED_LANGUAGES_MAX`) | Settings → Language preferences; Onboarding |

Defaults on account creation: `preferredGenres: ['phonk']`,
`preferredLanguages: ['English']`.

Rules guarantee: updates require authentication, `updatedAt == request.time`,
`affectedKeys().hasOnly([...allowed])` — so no extra field can be written to
the profile document even by a modified client.

## 2. Device preferences (localStorage — free, no schema change)

Stored under the key `arph0nx.recoPrefs` by
`src/services/preferenceStore.ts`, sanitised on every read/write:

| Field | Cap | Purpose |
| --- | --- | --- |
| `subgenres` | ≤20 strings ×64 chars | Favourite subgenres (child genres of the taxonomy) |
| `contentTypes` | ≤7, validated against the `ContentType` enum | Preferred content types (audio / official video / edits …) |
| `favoriteArtists` | ≤30 names ×64 chars | Pinned artists — strong ranking boost |
| `onboarded` | boolean | Onboarding completed **or skipped** — never re-prompts |

**Why localStorage?** The Firestore users update allow-list is a security
boundary (`hasOnly`) frozen for this project. Adding profile fields would
require weakening/changing the rules — explicitly forbidden. These three
fields are non-sensitive, per-device, and cost **₹0**. Genres/languages
(account) are the cross-device source of truth; extended prefs layer on top.

`favoriteArtists` is a *pin list*; the engine additionally derives artist
affinity at runtime from favourites + history, so pinned-only state is never
required for recommendations to work.

## 3. Onboarding (never blocks browsing)

`src/components/OnboardingModal.tsx`:

- Appears **once** for verified signed-in users who have not completed or
  skipped it (flag: `recoPrefs.onboarded`).
- Offers favourite genres, subgenres, languages, content types and favourite
  artists (suggested from the user's own favourites/history — never invented).
- **"Skip for now"** persists `onboarded: true` and closes — browsing is
  never blocked; the modal is also dismissible with the ✕.
- Everything is editable any time in **Settings → Discovery preferences**
  (which also has a "Re-run onboarding" button).
- Save path: genres/languages → `updateUserProfile` (Firestore);
  subgenres/content types/artists → `preferenceStore` (localStorage).

## 4. Privacy

- Preferences never leave the device except the two rules-allowlisted
  account fields above.
- No preference is readable by other users (profile reads are still governed
  by the existing rules; extended prefs are never uploaded at all).
- No new Firestore collections, documents, analytics events or listeners
  were created for preferences.
- Recommendations use preferences only in combination with the **owning
  user's** favourites/history (see RECOMMENDATION_ENGINE.md §6).

## 5. Editing reference

| Want to change | Where |
| --- | --- |
| Favourite genres | Settings → Genre preferences (account) |
| Preferred languages | Settings → Language preferences (account) |
| Subgenres / content types / favourite artists | Settings → Discovery preferences (device) |
| Redo first-run setup | Settings → Discovery preferences → "Re-run onboarding" |
| Clear device prefs | DevTools → localStorage → delete `arph0nx.recoPrefs` (account fields untouched) |

## 6. Verification

`npm run test:recommendations` includes sanitisation tests: trimming,
dedupe (case-insensitive), enum validation, per-field caps, `onboarded`
strictness, and localStorage round-trip — all offline (97 assertions total).
