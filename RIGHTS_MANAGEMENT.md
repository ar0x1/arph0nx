# Rights Management — Reports, Disputes & Playback Control (Milestone 6)

arph0nx treats catalogue metadata as claims, not proof: **public accessibility
never implies redistribution rights**. All rights handling is manual, local to
arph0nx, and documented.

## 1. Report categories

Users file reports from any track card (flag icon; verified accounts only;
`reporterId` is forced to the caller by rules):

| Category | Use for |
| --- | --- |
| Incorrect metadata (`wrong_genre`) | Wrong title/artist/genre/language |
| Broken playback (`broken_link`) | Removed/unavailable source |
| Duplicate track (`duplicate`) | Same recording already listed |
| Non-music content (`non_music`) | Gaming/vlog/podcast/etc. slipped in |
| Copyright / ownership (`copyright`) | Ownership or license disputes |
| Unauthorized media (`unauthorized_media`) | Uploaded without rights |
| Spam (`spam`) | Irrelevant/duplicate spam submissions |
| Other (`other`) | Anything else (free text required) |

Statuses: `open → reviewing → resolved | dismissed`. One report per track per
user (client guard; moderators see duplicates naturally).

## 2. Resolution documentation

- Resolving or dismissing **requires a written resolution** (enforced by
  `adminPolicy.reportUpdatePlan` before any write).
- The resolution is stored on the report (`resolution` field, admin-only
  write path) so the reporter can see the outcome, and mirrored into the
  immutable audit log with the previous→new status.
- If the deployed `firestore.rules` predate Milestone 6, the service falls
  back to a status-only write and still logs the full resolution in
  `/adminLogs` — redeploy rules to enable the on-document field.

## 3. Rights actions on disputed entries

For copyright/unauthorized-media reports the console offers **Archive track**:

1. Requires a written reason.
2. Sets the track to `archived` → it disappears from every public query
   (playback references are no longer reachable through arph0nx).
3. Marks the report `reviewing` with the resolution note.
4. Writes an audit entry (`rights_archive_track`).

This is a **local disabling of playback**, nothing more:

- arph0nx **never deletes content from Audius, YouTube, or any provider**.
- arph0nx **never claims to submit or process third-party takedowns** —
  rights holders must contact the provider that hosts the media.
- Restoring is explicit: Catalogue → Archived → Approve (audit-logged).

## 4. Source attribution & playback rules (unchanged from earlier milestones)

- Catalogue entries keep `originalSourceUrl`, `sourceProvider`,
  `externalProviderId`, `rightsStatus`, `creatorPermission`, and optional
  `attribution` — moderation edits never strip them.
- Playback stays on official external players: native audio only through the
  provider's official stream endpoint (Audius), YouTube only via official
  IFrame/embed — no extraction, no re-hosting, no ad bypass.
- An unauthorized external source is **never** converted into a native audio
  stream; `rightsStatus: restricted` entries keep honest unavailable states.
- Verify (catalogue row) checks reference liveness on demand; broken
  references are archived, not silently swapped.

## 5. Boundaries

- Reports and resolutions are visible only to the reporter and admins
  (rules: reporter-or-admin read; list is scoped the same way).
- Moderators document *what they did and why* — they do not adjudicate legal
  ownership. `resolved` means "action taken on arph0nx", not a legal ruling.
- No automated rights decisions, no paid monitoring services, no new
  analytics collections (₹0 / Spark only).
