# arph0nx

> **A universe of music.**  
> Independent music discovery and listening platform developed by **ar0x**.

Phonk is the flagship genre, alongside Drift Phonk, Brazilian Phonk, Memphis Phonk, Lo-Fi, Hindi/English music, Hip-Hop, Electronic, Classical, Rock, R&B, and music-centered visual edits (anime edits, automotive/drift edits, cinematic edits). Gaming videos, vlogs, tutorials, news, and podcasts are strictly excluded at the data model and moderation level.

## Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Backend Foundation:** Firebase (Spark free tier: Cloud Firestore, Firebase Authentication, Firestore Security Rules)
- **Discovery Providers:** Audius Open API (live, keyless) + YouTube Data API v3 (live behind a free referrer-restricted key; official-embed playback only) — see [`PROVIDER_SETUP.md`](./PROVIDER_SETUP.md)
- **Visual Direction:** *Noir Prestige* — warm near-black layered surfaces, ivory type, champagne-gold accent, soft depth and calm motion (refreshed via the emilkowalski/skills `emil-design-eng` skill; superseded the original Xerox monochrome look)

## Local Development

```bash
npm install
npm run dev
```

App runs on `http://localhost:3000`.

## Build & Verify

```bash
npm run lint
npm run build
npx eslint firestore.rules
npm run test            # all offline suites: providers + player + recommendations + admin
npm run test:providers      # offline provider suite (Audius + YouTube adapters)
npm run test:player         # offline player/queue/history suite
npm run test:recommendations  # offline rule-based recommendation engine suite
npm run test:admin          # offline admin control-center suite (moderation policy, audit, reports)
node scripts/smoke.mjs      # runtime render + player interaction smoke test
```

## Key Documentation

- [`ARENA_HANDOFF.md`](./ARENA_HANDOFF.md) — Full handoff guide for the next UI/feature phase
- [`FIREBASE_SETUP.md`](./FIREBASE_SETUP.md) — Provisioned Firebase project, database ID, auth setup, and rules deployment
- [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) — Complete Firestore collection & field reference
- [`FIRESTORE_RULES.md`](./FIRESTORE_RULES.md) — Security architecture, RBAC, and Red Team summary
- [`API_ARCHITECTURE.md`](./API_ARCHITECTURE.md) — Music provider adapters, compliance rules, and AI classification interface
- [`PLAYER_ARCHITECTURE.md`](./PLAYER_ARCHITECTURE.md) — Universal player state, queue, playback adapters (Audius/YouTube), keyboard controls
- [`PLAYLIST_SYSTEM.md`](./PLAYLIST_SYSTEM.md) — Playlists, favorites, listening history, and their write thresholds
- [`RECOMMENDATION_ENGINE.md`](./RECOMMENDATION_ENGINE.md) — Rule-based personalised discovery: exact weights, similarity formula, sections, limitations
- [`USER_PREFERENCES.md`](./USER_PREFERENCES.md) — Where preferences live (Firestore vs device), caps, onboarding, privacy
- [`ADMIN_GUIDE.md`](./ADMIN_GUIDE.md) — Admin provisioning (`/admins/{uid}` Console steps only — the owner-email fallback was removed in M7), the 11 console sections, permission boundaries
- [`MODERATION_GUIDE.md`](./MODERATION_GUIDE.md) — Music-only policy, statuses, required-reason workflows, audit trail
- [`RIGHTS_MANAGEMENT.md`](./RIGHTS_MANAGEMENT.md) — Report categories, resolutions, rights archiving, provider boundaries
- [`PROVIDER_SETUP.md`](./PROVIDER_SETUP.md) — Audius + YouTube setup, API key restrictions, quotas, playback rules, troubleshooting
- [`security_spec.md`](./security_spec.md) — Phase 0 invariants and Dirty Dozen adversarial payloads
- [`QUALITY_AUDIT.md`](./QUALITY_AUDIT.md) — Milestone 7 prioritized security/performance/a11y audit with final statuses
