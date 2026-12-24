import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../app/appContext';
import { updateUserProfile } from '../services/userService';
import { SUPPORTED_LANGUAGES } from '../providers/genreMapping';
import { CONTENT_TYPE_LABELS, ContentType } from '../types/models';
import { useEscapeKey } from '../hooks/useEscapeKey';

/**
 * First-run preference onboarding (Milestone 5).
 *
 * - Fully optional: "Skip for now" dismisses it and it never blocks
 *   browsing; preferences stay editable in Settings at any time.
 * - Genres + languages persist to the Firestore account profile (the
 *   rules-allowlisted fields); subgenres/content types/artists persist to
 *   the device preference store (no schema or rules changes).
 */
export function OnboardingModal() {
  const app = useApp();
  const user = app.user;

  const shouldOffer =
    Boolean(user && app.profile && user.emailVerified) && !app.recoPrefs.onboarded;

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [genres, setGenres] = useState<string[]>([]);
  const [subgenres, setSubgenres] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [contentTypes, setContentTypes] = useState<ContentType[]>([]);
  const [artists, setArtists] = useState<string[]>([]);
  const [artistDraft, setArtistDraft] = useState('');

  useEffect(() => {
    if (shouldOffer && !open) setOpen(true);
  }, [shouldOffer, open]);

  // Prefill from existing account + device preferences.
  useEffect(() => {
    if (!open) return;
    setGenres(app.profile?.preferredGenres ?? []);
    setLanguages(app.profile?.preferredLanguages ?? []);
    setSubgenres(app.recoPrefs.subgenres);
    setContentTypes(app.recoPrefs.contentTypes);
    setArtists(app.recoPrefs.favoriteArtists);
  }, [open, app.profile, app.recoPrefs]);

  const genreOptions = useMemo(() => {
    const slugs = new Set<string>(['phonk', 'lo-fi', 'hip-hop', 'english-songs', 'hindi-songs', 'electronic']);
    for (const g of app.genres) slugs.add(g.slug);
    for (const s of genres) slugs.add(s);
    return [...slugs].sort();
  }, [app.genres, genres]);

  const subgenreOptions = useMemo(() => {
    const slugs = new Set<string>();
    for (const g of app.genres) {
      if (g.parentGenre && genres.includes(g.parentGenre)) slugs.add(g.slug);
      if (g.parentGenre === 'phonk') slugs.add(g.slug);
    }
    for (const s of subgenres) slugs.add(s);
    return [...slugs].sort();
  }, [app.genres, genres, subgenres]);

  const artistSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const f of app.favorites) if (f.artistName) names.add(f.artistName);
    for (const h of app.history) if (h.artistName) names.add(h.artistName);
    for (const a of artists) names.add(a);
    return [...names].slice(0, 12);
  }, [app.favorites, app.history, artists]);

  const dismiss = () => {
    app.updateRecoPrefs({ onboarded: true });
    setOpen(false);
  };
  useEscapeKey(() => {
    if (open) dismiss();
  });

  if (!open || !shouldOffer || !user) return null;

  const toggle = <T,>(list: T[], value: T, set: (v: T[]) => void): void => {
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  const chip = (active: boolean) =>
    `px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
      active
        ? 'bg-[#F4F0E7] text-[#0C0B0A] border-[#F4F0E7]'
        : 'border-[#423D39] text-[#B6AFA2] hover:border-[#F4F0E7] hover:text-[#F4F0E7]'
    }`;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await updateUserProfile(user.uid, {
        preferredGenres: genres,
        preferredLanguages: languages,
      });
      app.updateRecoPrefs({
        subgenres,
        contentTypes,
        favoriteArtists: artists,
        onboarded: true,
      });
      await app.refreshLibrary();
      app.notify('Preferences saved — your homepage is now personalised.');
      setOpen(false);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto"
      role="dialog"
        data-app-modal
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-2xl border border-[#37322F] bg-[#141312] my-8">
        <div className="flex items-start justify-between gap-4 p-6 border-b border-[#2F2A26]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#7A746C]">
              Optional · takes 30 seconds
            </p>
            <h2 id="onboarding-title" className="text-2xl font-bold tracking-tight mt-1">
              Tune your discovery
            </h2>
            <p className="text-xs text-[#A29B8F] mt-1.5 leading-relaxed max-w-lg">
              Pick what you love and the homepage will rank Made for You, Because You Listen To,
              and similar sections around it. Rule-based, private to your account — no AI.
              You can change everything later in Settings.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close onboarding"
            className="p-1.5 text-[#A7A094] hover:text-[#F4F0E7] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[60vh] overflow-y-auto">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Favourite genres</p>
            <div className="flex flex-wrap gap-1.5">
              {genreOptions.map((slug) => (
                <button
                  key={slug}
                  type="button"
                  onClick={() => toggle(genres, slug, setGenres)}
                  aria-pressed={genres.includes(slug)}
                  className={chip(genres.includes(slug))}
                >
                  {slug}
                </button>
              ))}
            </div>
          </div>

          {subgenreOptions.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-semibold">Favourite subgenres</p>
              <div className="flex flex-wrap gap-1.5">
                {subgenreOptions.map((slug) => (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => toggle(subgenres, slug, setSubgenres)}
                    aria-pressed={subgenres.includes(slug)}
                    className={chip(subgenres.includes(slug))}
                  >
                    {slug}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-semibold">Preferred languages</p>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => toggle(languages, lang, setLanguages)}
                  aria-pressed={languages.includes(lang)}
                  className={chip(languages.includes(lang))}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">Preferred content types</p>
            <div className="flex flex-wrap gap-1.5">
              {(Object.entries(CONTENT_TYPE_LABELS) as [ContentType, string][]).map(
                ([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => toggle(contentTypes, value, setContentTypes)}
                    aria-pressed={contentTypes.includes(value)}
                    className={chip(contentTypes.includes(value))}
                  >
                    {label}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold">Favourite artists</p>
            <p className="text-[11px] text-[#7A746C]">
              Suggested from your favourites and history — tap to pin, or type your own.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {artistSuggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggle(artists, name, setArtists)}
                  aria-pressed={artists.includes(name)}
                  className={chip(artists.includes(name))}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={artistDraft}
                onChange={(e) => setArtistDraft(e.target.value)}
                maxLength={64}
                placeholder="Add an artist…"
                aria-label="Add favourite artist"
                className="flex-1 px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              />
              <button
                type="button"
                onClick={() => {
                  const name = artistDraft.trim();
                  if (name && !artists.some((a) => a.toLowerCase() === name.toLowerCase())) {
                    setArtists([...artists, name]);
                  }
                  setArtistDraft('');
                }}
                className="px-4 py-2 border border-[#48423F] text-xs font-semibold hover:border-[#F4F0E7] cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          {message && <p className="text-xs text-[#F4F0E7] border border-[#48423F] p-3">{message}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-6 border-t border-[#2F2A26]">
          <button
            type="button"
            onClick={dismiss}
            className="text-xs font-semibold text-[#A29B8F] hover:text-[#F4F0E7] underline underline-offset-4 cursor-pointer"
          >
            Skip for now — browse as-is
          </button>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-[#7A746C]">
              {genres.length} genres · {languages.length} languages
            </span>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy}
              className="px-5 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Saving…' : 'Save & personalise'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
