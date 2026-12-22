/**
 * ImportWizardModal — the admin import workflow (Milestone 3, steps 3–8):
 *
 *   3. Administrator reviews the normalized result
 *   4. Duplicate check (exact provider id via Firestore index + normalized
 *      identity matches — cross-provider matches are flagged, never merged)
 *   5. Verify original source + playback eligibility (live provider lookup)
 *   6. Assign genre, language and tags
 *   7. Submit to the pending catalogue
 *   8. Approve/reject happens later in Admin → Submissions (existing rules)
 *
 * Every write goes through trackService as the signed-in admin; firestore.rules
 * enforce the admin RBAC branch server-side.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../app/appContext';
import type { DiscoveryItem } from '../services/musicDiscoveryService';
import {
  findDuplicateTrack,
  importDiscoveredTrack,
  type PlaybackVerification,
  verifyPlaybackReference,
} from '../services/trackService';
import { findIdentityMatches, type IdentityMatch } from '../services/duplicateDetection';
import { SUPPORTED_LANGUAGES } from '../providers/genreMapping';
import { audiusProvider } from '../providers/audius/AudiusProvider';
import { youtubeProvider } from '../providers/youtube/YouTubeProvider';
import { isEmbedPlayable, isNativePlayable, playbackSupport } from '../player/playerContext';
import type { Track } from '../types/models';

interface ImportWizardModalProps {
  item: DiscoveryItem | null;
  onClose: () => void;
  onImported?: (track: Track) => void;
}

type DupState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'none' }
  | { phase: 'exact'; existingId: string }
  | { phase: 'possible'; matches: IdentityMatch[] };

type SrcState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'ok'; detail: string }
  | { phase: 'warn'; detail: string }
  | { phase: 'fail'; detail: string };

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-3 py-1.5 border-b border-[#1F1F1F] last:border-b-0">
      <dt className="font-mono text-[10px] uppercase tracking-widest text-[#737373] sm:w-36 shrink-0">
        {label}
      </dt>
      <dd className="text-xs text-[#D4D4D4] break-words min-w-0">{value}</dd>
    </div>
  );
}

export function ImportWizardModal({ item, onClose, onImported }: ImportWizardModalProps) {
  const app = useApp();
  const adminUid = app.isAdmin && app.user?.uid ? app.user.uid : null;

  const [page, setPage] = useState<'review' | 'assign' | 'done'>('review');
  const [dup, setDup] = useState<DupState>({ phase: 'idle' });
  const [confirmedPossible, setConfirmedPossible] = useState(false);
  const [src, setSrc] = useState<SrcState>({ phase: 'idle' });
  const [primaryGenre, setPrimaryGenre] = useState('');
  const [language, setLanguage] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Track | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reset whenever a new item opens.
  useEffect(() => {
    if (!item) return;
    setPage('review');
    setDup({ phase: 'idle' });
    setConfirmedPossible(false);
    setSrc({ phase: 'idle' });
    setPrimaryGenre(item.track.primaryGenre);
    setLanguage(item.track.language);
    setTagsInput(
      item.track.tags
        .filter((t) => t !== 'provider-discovery' && t !== 'needs-review')
        .join(', ')
    );
    setSubmitting(false);
    setCreated(null);
    setSubmitError(null);
  }, [item]);

  if (!item || !adminUid) return null;

  const { track, candidate } = item;

  const runDuplicateCheck = async () => {
    setDup({ phase: 'checking' });
    try {
      const exact = await findDuplicateTrack(candidate.sourceProvider, candidate.externalProviderId);
      if (exact) {
        setDup({ phase: 'exact', existingId: exact.id });
        return;
      }
      const possible = findIdentityMatches(
        track.title,
        track.artistName,
        app.tracks,
        undefined
      ).filter((m) => m.sourceProvider !== candidate.sourceProvider || m.externalProviderId !== candidate.externalProviderId);
      if (possible.length > 0) {
        setDup({ phase: 'possible', matches: possible });
      } else {
        setDup({ phase: 'none' });
      }
    } catch (err) {
      setDup({ phase: 'none' });
      // Exact-index lookup failed (offline) — surface honestly, keep going.
      app.notify(err instanceof Error ? err.message : 'Duplicate check failed — verify manually.');
    }
  };

  const runSourceCheck = async () => {
    setSrc({ phase: 'checking' });
    try {
      const live =
        item.provider === 'audius'
          ? await audiusProvider.getById(candidate.externalProviderId)
          : await youtubeProvider.getById(candidate.externalProviderId);

      if (!live) {
        setSrc({ phase: 'fail', detail: 'Provider no longer returns this item — do not import.' });
        return;
      }

      const support = playbackSupport(track);
      const nativeOk = isNativePlayable(track);
      const embedOk = isEmbedPlayable(track);
      const eligible = support.playable && (nativeOk || embedOk);

      const verification: PlaybackVerification = await verifyPlaybackReference(track);
      if (verification.status === 'broken') {
        setSrc({ phase: 'fail', detail: verification.detail });
        return;
      }
      setSrc({
        phase: eligible ? 'ok' : 'warn',
        detail: `${support.label} — ${support.detail} Provider check: ${verification.detail}`,
      });
    } catch (err) {
      setSrc({
        phase: 'warn',
        detail: `Live source check unavailable (${err instanceof Error ? err.message : 'network error'}). Review the original link manually before importing.`,
      });
    }
  };

  const canProceed =
    (dup.phase === 'none' || dup.phase === 'possible') &&
    (dup.phase !== 'possible' || confirmedPossible) &&
    (src.phase === 'ok' || src.phase === 'warn');

  const submit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, '-'))
        .filter(Boolean);
      const createdDoc = await importDiscoveredTrack(adminUid, candidate, {
        primaryGenre,
        language,
        tags,
      });
      setCreated(createdDoc);
      setPage('done');
      onImported?.(createdDoc);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const stepBadge = (n: number, label: string, active: boolean, done: boolean) => (
    <span
      className={`px-2 py-0.5 border font-mono text-[9px] uppercase tracking-widest ${
        active
          ? 'border-[#F5F5F5] bg-[#F5F5F5] text-[#090909]'
          : done
            ? 'border-[#3ECF6A] text-[#8FE0AC]'
            : 'border-[#333333] text-[#737373]'
      }`}
    >
      {n}. {label}
    </span>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
        data-app-modal
      aria-modal="true"
      aria-label="Import discovery result to catalogue"
    >
      <div className="bg-[#0C0C0C] border border-[#333333] w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 bg-[#0C0C0C] border-b border-[#262626] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
              Import to pending catalogue · {item.providerLabel}
            </p>
            <p className="text-sm font-semibold text-[#F5F5F5] truncate mt-0.5" title={track.title}>
              {track.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import wizard"
            className="p-1.5 border border-[#333333] text-[#B3B3B3] hover:text-[#F5F5F5] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-3 flex flex-wrap gap-1.5 border-b border-[#1F1F1F]">
          {stepBadge(3, 'Review', page === 'review', page !== 'review')}
          {stepBadge(4, 'Duplicates', page === 'review' && dup.phase !== 'idle', page !== 'review')}
          {stepBadge(5, 'Source', page === 'review' && src.phase !== 'idle', page !== 'review')}
          {stepBadge(6, 'Assign', page === 'assign', page === 'done')}
          {stepBadge(7, 'Submit', page === 'assign' && submitting, page === 'done')}
        </div>

        {page === 'review' ? (
          <div className="px-4 sm:px-5 py-4 space-y-4">
            <dl>
              <Row label="Title" value={track.title} />
              <Row label="Artist" value={track.artistName} />
              <Row
                label="Source"
                value={
                  <a
                    href={track.originalSourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline underline-offset-2 text-[#9ECBFF] hover:text-[#F5F5F5] break-all"
                  >
                    {track.originalSourceUrl}
                  </a>
                }
              />
              <Row
                label="Provider IDs"
                value={
                  <span className="font-mono text-[11px]">
                    {candidate.sourceProvider} / {candidate.externalProviderId}
                  </span>
                }
              />
              <Row
                label="Attribution"
                value={candidate.attribution || `${track.artistName} on ${item.providerLabel}`}
              />
              <Row label="Genre (suggested)" value={track.genres.join(', ')} />
              <Row label="Language (inferred)" value={track.language} />
              <Row label="Content type" value={track.contentType} />
              <Row
                label="Duration"
                value={track.durationSec ? `${Math.floor(track.durationSec / 60)}:${String(Math.floor(track.durationSec % 60)).padStart(2, '0')}` : '—'}
              />
              <Row label="Published" value={candidate.publishedAt?.slice(0, 10) ?? '—'} />
              <Row
                label="Playback"
                value={`${track.playbackMode} · rights ${track.rightsStatus} · permission ${track.creatorPermission}`}
              />
              <Row
                label="Screening"
                value={
                  <span>
                    <strong className="uppercase">{item.contentVerdict}</strong>
                    {item.contentReasons.length > 0 ? ` — ${item.contentReasons.join('; ')}` : ''}
                    <span className="block text-[11px] text-[#737373] mt-0.5">
                      Deterministic keyword rules only — a human approval step always follows.
                    </span>
                  </span>
                }
              />
            </dl>

            {/* Step 4 — duplicates */}
            <div className="border border-[#262626] bg-[#0E0E0E] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                  Step 4 · Duplicate check
                </p>
                <button
                  type="button"
                  onClick={() => void runDuplicateCheck()}
                  disabled={dup.phase === 'checking'}
                  className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest cursor-pointer disabled:opacity-50"
                >
                  {dup.phase === 'checking' ? 'Checking…' : 'Check duplicates'}
                </button>
              </div>
              {dup.phase === 'none' ? (
                <p className="text-xs text-[#8FE0AC]">
                  ✓ No exact (provider, id) match and no normalized identity match in the loaded
                  catalogue.
                </p>
              ) : null}
              {dup.phase === 'exact' ? (
                <p className="text-xs text-[#FF9C9C]">
                  ✕ Already in the catalogue as <span className="font-mono">{dup.existingId}</span> —
                  repeated imports of this provider item are blocked.
                </p>
              ) : null}
              {dup.phase === 'possible' ? (
                <div className="space-y-2">
                  <p className="text-xs text-[#F0C28F]">
                    ⚠ Same normalized title + artist found ({dup.matches.length}). Different
                    providers are never auto-merged — confirm this is the same recording:
                  </p>
                  <ul className="space-y-1">
                    {dup.matches.map((m) => (
                      <li key={m.trackId} className="text-[11px] text-[#D4D4D4] font-mono">
                        {m.trackId} · {m.sourceProvider}:{m.externalProviderId} — {m.title}
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-start gap-2 text-xs text-[#D4D4D4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmedPossible}
                      onChange={(e) => setConfirmedPossible(e.target.checked)}
                      className="mt-0.5"
                    />
                    I reviewed the matches — this is a distinct recording, import anyway.
                  </label>
                </div>
              ) : null}
            </div>

            {/* Step 5 — source verification */}
            <div className="border border-[#262626] bg-[#0E0E0E] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                  Step 5 · Source & playback eligibility
                </p>
                <button
                  type="button"
                  onClick={() => void runSourceCheck()}
                  disabled={src.phase === 'checking'}
                  className="px-3 py-1.5 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] hover:bg-[#121212] font-mono text-[10px] uppercase tracking-widest cursor-pointer disabled:opacity-50"
                >
                  {src.phase === 'checking' ? 'Verifying…' : 'Verify source'}
                </button>
              </div>
              {src.phase === 'ok' ? <p className="text-xs text-[#8FE0AC]">✓ {src.detail}</p> : null}
              {src.phase === 'warn' ? <p className="text-xs text-[#F0C28F]">⚠ {src.detail}</p> : null}
              {src.phase === 'fail' ? <p className="text-xs text-[#FF9C9C]">✕ {src.detail}</p> : null}
              {src.phase === 'idle' ? (
                <p className="text-xs text-[#737373]">
                  Checks that the provider still returns this item and that its playback mode is
                  eligible under the rights gate.
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setPage('assign')}
                disabled={!canProceed}
                className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Continue to assignment
              </button>
            </div>
            {!canProceed && dup.phase !== 'idle' && src.phase !== 'idle' ? (
              <p className="text-[11px] text-[#737373]">
                Complete both checks (and confirm any possible duplicates) to continue. Exact
                duplicates and failed source checks cannot be imported.
              </p>
            ) : null}
          </div>
        ) : null}

        {page === 'assign' ? (
          <div className="px-4 sm:px-5 py-4 space-y-4">
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                  Primary genre *
                </span>
                <select
                  value={primaryGenre}
                  onChange={(e) => setPrimaryGenre(e.target.value)}
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                >
                  {app.genres.length === 0 ? <option value="">Loading genres…</option> : null}
                  {app.genres.map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.name}
                    </option>
                  ))}
                  {primaryGenre && !app.genres.some((g) => g.slug === primaryGenre) ? (
                    <option value={primaryGenre}>{primaryGenre}</option>
                  ) : null}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                  Language *
                </span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                >
                  {(SUPPORTED_LANGUAGES as readonly string[]).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                  {language && !(SUPPORTED_LANGUAGES as readonly string[]).includes(language) ? (
                    <option value={language}>{language}</option>
                  ) : null}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#A3A3A3]">
                  Tags (comma-separated)
                </span>
                <input
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="phonk, drift, hindi"
                  className="w-full bg-[#141414] border border-[#333333] text-[#F5F5F5] text-sm px-3 py-2"
                />
              </label>

              <p className="text-[11px] text-[#737373] leading-relaxed">
                This creates a <span className="font-mono text-[#B3B3B3]">pending</span> catalogue
                entry attributed to you. It will not appear publicly until you approve it in Admin
                → Submissions (enforced by Firestore Security Rules, not the UI).
              </p>
            </div>

            {submitError ? <p className="text-xs text-[#FF9C9C]">{submitError}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPage('review')}
                className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
              >
                Back to review
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={submitting || !primaryGenre || !language}
                className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {submitting ? 'Saving…' : 'Submit to pending catalogue'}
              </button>
            </div>
          </div>
        ) : null}

        {page === 'done' && created ? (
          <div className="px-4 sm:px-5 py-6 space-y-4 text-center">
            <p className="text-sm text-[#8FE0AC]">
              ✓ Saved as pending catalogue entry{' '}
              <span className="font-mono">{created.id}</span>
            </p>
            <p className="text-xs text-[#9E9E9E] max-w-md mx-auto">
              Review and approve or reject it in Admin → Submissions. Only approved entries appear
              in the public catalogue.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  app.navigate('admin');
                }}
                className="px-4 py-2 bg-[#F5F5F5] text-[#090909] font-mono text-[10px] font-bold uppercase tracking-widest hover:bg-white cursor-pointer"
              >
                Open admin console
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-[#3A3A3A] text-[#B3B3B3] hover:text-[#F5F5F5] font-mono text-[10px] uppercase tracking-widest cursor-pointer"
              >
                Back to discovery
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
