# Quality Audit — Prioritized Findings (Milestone 7)

Audited: 2026-12-20 · Scope: full repository (architecture, security, rules,
dependencies, performance, accessibility, metadata, docs, tests).
**No code was changed before this report was written.**

Priority: **P0** = security/critical · **P1** = correctness · **P2** =
performance/quality · **P3** = polish.

---

## P0 — Security

| # | Finding | Status after M7 |
| --- | --- | --- |
| P0-1 | **Hardcoded owner-email admin fallback**: `firestore.rules isAdmin()` accepted `request.auth.token.email == 'killtoneizuku@gmail.com'`, mirrored by `BOOTSTRAPPED_ADMIN_EMAIL` in `src/services/firebase.ts` and `isBootstrappedAdmin()`. Any verified account with that email — or a future copy-paste of the pattern — silently bypasses the `/admins/{uid}` allowlist. | **FIXED** — email fallback removed from rules, client code, and all operational docs. Admin = `/admins/{uid}` document only (Console-provisioned, zero client writes). Regression test asserts no email-based admin path remains. |
| P0-2 | Secrets in git history: scanned all commits for `AIza`, private keys, tokens, passwords. | **PASSED** — no credentials found. `firebase-applet-config.json.apiKey` is Firebase *client* config (public by design, documented); YouTube key is env-only (`VITE_YOUTUBE_DATA_API_KEY`), never committed. |
| P0-3 | Rules blueprint integrity: default deny, approved-music public reads, owner-scoped favorites/history/PII, admin-only moderation/audit collections, immutable `adminLogs`, no self-approval. | **PASSED** (static review + `eslint firestore.rules` + spec cases). Emulator execution: **NOT TESTED** (no emulator in sandbox — see P1-6). |
| P0-4 | Frontend `isAdmin` could be mistaken for authorization. | **PASSED** — visibility only; every admin read/write re-enforced by rules (documented in ADMIN_GUIDE). |

## P1 — Correctness / dependencies

| # | Finding | Status after M7 |
| --- | --- | --- |
| P1-1 | **Unused dependencies**: `@google/genai` (an AI SDK — policy violation to even ship), `express`, `dotenv`, `esbuild`, `@types/express` — zero imports anywhere. `eslint` + rules plugin live in `dependencies` instead of `devDependencies`. | **FIXED** — removed; eslint tooling moved to devDependencies. |
| P1-2 | M6 rules additions (`report.resolution`, `adminLogs.reason/changeSummary`, `playlist.isFeatured`) require a **manual rules redeploy**; until then the client degrades (documented fallbacks; feature button errors honestly). | **MANUAL STEP** — listed in the launch checklist (§15 report). |
| P1-3 | `App.tsx` eagerly imports every view → 1.2 MB single JS bundle. | **FIXED** — non-landing views lazy-loaded (Discover stays eager); bundle split. |
| P1-4 | Modals (Auth, Onboarding, Report, catalogue/genre/artist/playlist editors) lacked Escape-to-close. | **FIXED** — shared `useEscapeKey` hook wired into all dialogs. |
| P1-5 | Duplicate admin-panel fetches when switching console tabs (each panel remounts and re-reads its bounded data). | **ACCEPTED** — bounded (≤30 docs), admin-only, no listeners; documented as a trade-off for simplicity. |
| P1-6 | `firestore.rules.test.ts` requires the Firebase Emulator Suite to execute; not runnable in this sandbox. | **NOT TESTED (blocked by environment)** — cases maintained as a spec; manual step before launch. |

## P2 — Performance

| # | Finding | Status after M7 |
| --- | --- | --- |
| P2-1 | Single 1.2 MB entry bundle (firebase + react + all views). | **FIXED** via route-level code splitting (P1-3). |
| P2-2 | Firestore: all queries bounded/paginated; zero real-time listeners outside auth subscription; catalogue fetched once per session (`AppContext`); recommendations computed from already-fetched state. | **PASSED** (static review). |
| P2-3 | Player: one `<audio>` instance (M4 design), embed host destroyed on unmount, stream re-resolved per play, listeners cleaned in effects (StrictMode-safe flags), history writes capped (3/track). | **PASSED** (covered by `test:player`). |
| P2-4 | Images: `loading="lazy"` + `onError` fallbacks on artwork; grain layer is a single fixed overlay (no animation loop). | **PASSED**. |
| P2-5 | React re-renders: context values memoized; personalized sections memoized; toast auto-clears. | **PASSED** — no further hot spots identified without profiling tooling (profiling **NOT TESTED** — no browser in sandbox). |

## P3 — Responsive design, accessibility, metadata, design

| # | Finding | Status after M7 |
| --- | --- | --- |
| P3-1 | Responsive: modals use `max-h-[92vh] overflow-y-auto`; activity-log table wrapped in `overflow-x-auto`; grids are `grid-cols-2→4` responsive; mobile nav exists. | **STATIC REVIEW ONLY** — real device testing **NOT TESTED** (no browsers/devices in sandbox). |
| P3-2 | Focus states / reduced motion. | **PASSED (pre-existing)** — `index.css` already defines a global `:focus-visible` monochrome outline, a `prefers-reduced-motion` override, and `overflow-x: clip` (verified in M7; no change needed). |
| P3-3 | Skip-to-content link, `aria-*` labels, `role="dialog"`/`aria-modal` present on dialogs; toast is `aria-live`. | **PASSED**. |
| P3-4 | Metadata: title/description/OG present; **favicon and theme-color missing**. | **FIXED** — SVG favicon + `theme-color` added. No user data in metadata (checked). |
| P3-5 | Design: Grainy Xerox monochrome identity intact (no gradients/neon/glassmorphism found); empty/error/loading states exist per surface. | **PASSED** — no visual redesign performed. |

## Platform quality (music-only) & regression

- Music-only enforcement: deterministic classifier routes (`routeClassificationToModerationStatus`),
  submission rules force `isMusicRelated: true` + `aiConfidence: 0`, moderation
  gates in `adminPolicy`, duplicate detection — covered by tests; **new tests
  added in M7** for the classifier routing.
- Guest journey: **PASSED** (smoke, 20 checks, offline).
- User/admin journeys: unit-covered (516 offline assertions across 4 suites) but **live end-to-end NOT
  TESTED** (requires the production Firebase project + credentials — blocked
  by authorization/environment).
- Providers: Audius/YouTube adapters, failures, quota exhaustion, keyless
  fallback — **PASSED** (mocked offline suite, 228 assertions). Live provider
  calls **NOT TESTED** from the sandbox beyond M2/M3 recorded checks.

## Dependency & zero-budget review

| Dependency | Used? | Cost |
| --- | --- | --- |
| firebase (auth/firestore) | yes | Spark free tier |
| react/react-dom/lucide-react | yes | free |
| tailwind/vite/typescript toolchain | yes | free |
| @firebase/eslint-plugin-security-rules | yes (lint) | free |
| ~~@google/genai, express, dotenv, esbuild, @types/express~~ | **removed (unused)** | — |

No billing-triggering APIs exist in the codebase (no Cloud Functions, no
Storage, no Blaze-only features). Firebase billing status itself cannot be
verified from the sandbox — **MANUAL CHECK** in Console (launch checklist).
