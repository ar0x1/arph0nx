# Moderation Guide — Human Review Workflow (Milestone 6)

arph0nx moderation is **deterministic rules + human decisions only**. There is
no AI classifier in the loop: user submissions are forced to `aiConfidence: 0`
by the security rules, and every uncertain item is reviewed by a person.

## 1. The music-only policy (permanent)

**Allowed:** music tracks, official music videos, music visualizers, music
edits (anime edits, drift/automotive edits, cinematic edits), and every
legitimate music genre — Phonk is the flagship, never a restriction. Hindi,
English, Lo-Fi, Hip-Hop, Electronic and all other real genres get equal
support.

**Always reject:** gaming videos, vlogs, tutorials, podcasts, news, unrelated
entertainment, and any other non-music material.

**Never reject legitimate non-Phonk music.**

## 2. Moderation statuses (track documents)

| Status | Meaning | Public? |
| --- | --- | --- |
| `pending` | Awaiting first human review | No |
| `approved` | Human-approved, music-related | Yes (public catalogue) |
| `rejected` | Refused — kept for audit, never shown | No |
| `flagged` | Needs a second look (rights, duplicates, quality) | No |
| `archived` | Pulled from public view (unavailable / disputed) — reversible | No |

Prefer **archive** over delete everywhere. Deletion is reserved for catalogue
hygiene (true junk), is admin-only, and is audit-logged.

## 3. Required reasons

`adminPolicy.assertReason` refuses the write unless a human reason is present
for: **reject, flag, archive, playlist archive, report resolve, report
dismiss**. Reasons are:

- stored on the queue item (`notes`) where the schema supports it, and
- always recorded in the immutable `/adminLogs` entry (`reason` field +
  previous→updated `changeSummary`).

Approvals do not require a reason but are still logged with the status change.

## 4. Workflows

### Pending submissions (creator uploads / imports)

1. Open **Pending Submissions** — full metadata (artwork, source URL,
   provider, rights status, permission, submitter, date) is shown.
2. **Approve** → passes `canApproveTrack`: refuses if `isMusicRelated` is
   false or a blocking rights report (`non_music`, `copyright`,
   `unauthorized_media`) is open.
3. **Reject** → type the reason (e.g. "Gaming video — non-music content").
4. **Flag** → type the reason; entry becomes `flagged` for a second pass.
5. **Correct** → fix title/artist/genre/language; status stays `pending`
   (approval is always a separate explicit decision).

### Content Moderation queue

- Queue items arrive from imports/flags with a machine-provided `reason`
  (display-only legacy `aiConfidence`).
- Actions map to queue statuses: approve → `approved`, reject → `rejected`,
  flag → `in_review` with a `FLAGGED — …` note (the queue schema has no
  separate flagged state; the track itself is flagged via Catalogue).
- Reject and flag require reasons; approve accepts an optional note.

### Catalogue (approved entries)

- Edit metadata any time (including artwork URLs — HTTPS only).
- **Verify** checks the playback reference against the provider (bounded,
  manual, zero background work).
- **Archive** pulls an entry (broken link, rights doubt) without deleting it;
  **Restore** = Approve from the Archived filter.

### Reports (user-filed)

See RIGHTS_MANAGEMENT.md — resolving/dismissing a report requires a written
resolution visible to the reporter.

## 5. What moderation must never do

- Approve non-music content, or reject music for not being Phonk.
- Run "AI moderation" or auto-approve anything (thresholds in
  `/systemSettings` are legacy, inert).
- Weaken Firestore rules to make a workflow pass.
- Delete provider-side content or claim to act on a provider's behalf.
- Touch another user's private playlists without a documented moderation
  reason (archive-only, reason required, audit-logged).

## 6. Audit trail

Every action writes (best-effort, never blocking) an `/adminLogs` document:

```
id, actorId, action, targetCollection, targetId, summary,
reason? , changeSummary?, createdAt
```

Logs are append-only (`update/delete: if false` in rules) and hold no private
PII beyond admin UIDs and catalogue identifiers.
