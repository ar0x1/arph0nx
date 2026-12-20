import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  firebaseProjectId,
  firestoreDatabaseId,
  type ConnectionCheckResult,
} from '../services/firebase';
import { isBootstrappedAdmin, logout } from '../services/authService';
import {
  runFirestoreVerification,
  seedStarterGenresAndCatalog,
  type DiagnosticReport,
} from '../services/seedService';
import { updateUserProfile } from '../services/userService';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import { CONTENT_TYPE_LABELS, ContentType, type UserProfile } from '../types/models';
import { SectionHeader } from '../components/ui/SectionHeader';
import { ProviderStatusPanel } from '../components/ProviderStatusPanel';
import { Chip } from '../components/ui/Chip';

const COMMON_LANGUAGES = ['English', 'Hindi', 'Instrumental', 'Portuguese', 'Spanish'];

interface SettingsSection {
  id: string;
  label: string;
}

const SECTIONS: SettingsSection[] = [
  { id: 'account', label: 'Account' },
  { id: 'profile', label: 'Profile' },
  { id: 'genres', label: 'Genres' },
  { id: 'languages', label: 'Languages' },
  { id: 'playback', label: 'Playback' },
  { id: 'firebase', label: 'Firebase' },
  { id: 'providers', label: 'Providers' },
  { id: 'about', label: 'About' },
];

function SectionShell({
  id,
  title,
  subtitle,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section id={`settings-${id}`} className="space-y-4 scroll-mt-32">
      <div className="border-b border-[#262626] pb-3">
        <h3 className="text-lg font-bold text-[#F5F5F5]">{title}</h3>
        {subtitle && <p className="text-xs text-[#9E9E9E] mt-1">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

export function SettingsView() {
  const app = useApp();
  const player = usePlayer();
  const user = app.user;
  const profile = app.profile;
  const connection: ConnectionCheckResult | null = app.connection;
  const isAdmin = isBootstrappedAdmin(user);

  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [diag, setDiag] = useState<DiagnosticReport | null>(null);

  // Preference drafts
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [customGenre, setCustomGenre] = useState('');
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [customLanguage, setCustomLanguage] = useState('');

  // Device-level discovery preferences (localStorage — USER_PREFERENCES.md)
  const [selectedSubgenres, setSelectedSubgenres] = useState<string[]>([]);
  const [selectedContentTypes, setSelectedContentTypes] = useState<ContentType[]>([]);
  const [favoriteArtists, setFavoriteArtists] = useState<string[]>([]);
  const [customArtist, setCustomArtist] = useState('');

  useEffect(() => {
    setSelectedSubgenres(app.recoPrefs.subgenres);
    setSelectedContentTypes(app.recoPrefs.contentTypes);
    setFavoriteArtists(app.recoPrefs.favoriteArtists);
  }, [app.recoPrefs]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setSelectedGenres(profile.preferredGenres || []);
      setSelectedLanguages(profile.preferredLanguages || []);
    } else if (user) {
      setDisplayName(user.displayName || '');
    }
  }, [profile, user]);

  const genreOptions = useMemo(() => {
    const slugs = new Set(app.genres.map((g) => g.slug));
    for (const s of selectedGenres) slugs.add(s);
    return [...slugs].sort();
  }, [app.genres, selectedGenres]);

  const languageOptions = useMemo(() => {
    const set = new Set<string>(COMMON_LANGUAGES);
    for (const l of selectedLanguages) set.add(l);
    return [...set].sort();
  }, [selectedLanguages]);

  const subgenreOptions = useMemo(() => {
    const slugs = new Set<string>();
    for (const g of app.genres) {
      if (g.parentGenre) slugs.add(g.slug);
    }
    for (const s of selectedSubgenres) slugs.add(s);
    return [...slugs].sort();
  }, [app.genres, selectedSubgenres]);

  const artistSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const f of app.favorites) if (f.artistName) names.add(f.artistName);
    for (const h of app.history) if (h.artistName) names.add(h.artistName);
    for (const a of favoriteArtists) names.add(a);
    return [...names].slice(0, 15);
  }, [app.favorites, app.history, favoriteArtists]);

  const handleSaveDiscoveryPrefs = () => {
    app.updateRecoPrefs({
      subgenres: selectedSubgenres,
      contentTypes: selectedContentTypes,
      favoriteArtists,
    });
    setMessage('Discovery preferences saved to this device.');
  };

  const requireSignIn = () => app.openAuth();

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return requireSignIn();
    setBusy(true);
    setMessage(null);
    try {
      await updateUserProfile(user.uid, { displayName });
      await app.refreshLibrary();
      setMessage('Profile saved to Firestore.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreferences = async () => {
    if (!user) return requireSignIn();
    setBusy(true);
    setMessage(null);
    try {
      await updateUserProfile(user.uid, {
        preferredGenres: selectedGenres,
        preferredLanguages: selectedLanguages,
      });
      await app.refreshLibrary();
      setMessage('Genre and language preferences saved to Firestore.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const report = await runFirestoreVerification(user?.uid, user?.emailVerified);
      setDiag(report);
      setMessage(
        report.publicReadOk
          ? 'Firestore verification check finished.'
          : report.error || 'Verification failed.'
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Diagnostics failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeed = async () => {
    if (!user || !isAdmin) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await seedStarterGenresAndCatalog(user.uid);
      await app.reloadCatalog();
      setMessage(
        `Seeded ${res.genresWritten} genres, ${res.artistsWritten} artists, and ${res.tracksWritten} reference entries.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Seeding failed.');
    } finally {
      setBusy(false);
    }
  };

  const toggleIn = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  return (
    <div className="space-y-10 max-w-4xl">
      <div className="border-b border-[#262626] pb-5 space-y-4">
        <SectionHeader
          title="Settings"
          subtitle="Account, preferences, Firebase diagnostics, and application information."
        />
        <nav className="flex flex-wrap gap-1.5" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#settings-${s.id}`}
              className="px-3 py-1.5 border border-[#333333] text-[11px] font-semibold text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] transition-colors"
            >
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      {message && (
        <p className="text-xs text-[#F5F5F5] border border-[#404040] bg-[#141414] px-4 py-3" role="status">
          {message}
        </p>
      )}

      {/* ACCOUNT */}
      <SectionShell id="account" title="Account" subtitle="Authentication and session.">
        {!user ? (
          <div className="border border-[#262626] bg-[#0F0F0F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[#A3A3A3]">Browsing anonymously with read-only public access.</p>
            <button
              type="button"
              onClick={app.openAuth}
              className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] whitespace-nowrap cursor-pointer"
            >
              Sign in
            </button>
          </div>
        ) : (
          <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <dt className="text-[#8C8C8C]">Email</dt>
                <dd className="font-mono text-[#F5F5F5] mt-1 break-all">{user.email}</dd>
              </div>
              <div>
                <dt className="text-[#8C8C8C]">Verification</dt>
                <dd className="font-mono text-[#F5F5F5] mt-1">
                  {user.emailVerified ? 'verified' : 'unverified — required for writes'}
                </dd>
              </div>
              <div>
                <dt className="text-[#8C8C8C]">Role</dt>
                <dd className="font-mono text-[#F5F5F5] mt-1">
                  {isAdmin ? 'Verified admin' : 'Standard listener'}
                </dd>
              </div>
              <div>
                <dt className="text-[#8C8C8C]">User ID</dt>
                <dd className="font-mono text-[#F5F5F5] mt-1 break-all">{user.uid}</dd>
              </div>
            </dl>
            <div className="border-t border-[#222222] pt-4">
              <button
                type="button"
                onClick={() => void logout()}
                className="px-5 py-2 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] cursor-pointer"
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </SectionShell>

      {/* PROFILE */}
      <SectionShell
        id="profile"
        title="Profile"
        subtitle="Public-facing display name stored at /users/{uid}."
      >
        {!user ? (
          <p className="text-sm text-[#A3A3A3]">Sign in to edit your profile.</p>
        ) : (
          <form onSubmit={handleSaveProfile} className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
            <div>
              <label htmlFor="set-name" className="block text-xs text-[#A3A3A3] mb-1">
                Display name
              </label>
              <input
                id="set-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
            >
              Save profile
            </button>
          </form>
        )}
      </SectionShell>

      {/* GENRE PREFERENCES */}
      <SectionShell
        id="genres"
        title="Genre preferences"
        subtitle="Saved to your Firestore profile and used to shape recommendations."
      >
        {!user ? (
          <p className="text-sm text-[#A3A3A3]">Sign in to save genre preferences.</p>
        ) : (
          <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
            <div className="flex flex-wrap gap-2">
              {genreOptions.map((slug) => (
                <Chip
                  key={slug}
                  label={slug}
                  active={selectedGenres.includes(slug)}
                  onClick={() => setSelectedGenres((prev) => toggleIn(prev, slug))}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <label htmlFor="pref-genre" className="text-xs text-[#A3A3A3]">
                Add genre slug:
              </label>
              <input
                id="pref-genre"
                value={customGenre}
                onChange={(e) => setCustomGenre(e.target.value)}
                placeholder="wave"
                className="px-3 py-1.5 bg-[#090909] border border-[#303030] text-xs text-[#F5F5F5] w-36"
              />
              <button
                type="button"
                onClick={() => {
                  const v = customGenre.trim().toLowerCase().replace(/\s+/g, '-');
                  if (v) setSelectedGenres((prev) => toggleIn(prev, v));
                  setCustomGenre('');
                }}
                className="px-3 py-1.5 border border-[#404040] text-xs font-semibold text-[#F5F5F5] hover:border-[#F5F5F5] cursor-pointer"
              >
                Add
              </button>
            </div>
            <p className="font-mono text-[11px] text-[#9E9E9E]">
              Selected: {selectedGenres.length ? selectedGenres.join(', ') : 'none'}
            </p>
            <button
              type="button"
              onClick={() => void handleSavePreferences()}
              disabled={busy}
              className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
            >
              Save preferences
            </button>
          </div>
        )}
      </SectionShell>

      {/* LANGUAGE PREFERENCES */}
      <SectionShell
        id="languages"
        title="Language preferences"
        subtitle="Preferred languages for discovery sections."
      >
        {!user ? (
          <p className="text-sm text-[#A3A3A3]">Sign in to save language preferences.</p>
        ) : (
          <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
            <div className="flex flex-wrap gap-2">
              {languageOptions.map((lang) => (
                <Chip
                  key={lang}
                  label={lang}
                  active={selectedLanguages.includes(lang)}
                  onClick={() => setSelectedLanguages((prev) => toggleIn(prev, lang))}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <label htmlFor="pref-lang" className="text-xs text-[#A3A3A3]">
                Add language:
              </label>
              <input
                id="pref-lang"
                value={customLanguage}
                onChange={(e) => setCustomLanguage(e.target.value)}
                placeholder="Tamil"
                className="px-3 py-1.5 bg-[#090909] border border-[#303030] text-xs text-[#F5F5F5] w-36"
              />
              <button
                type="button"
                onClick={() => {
                  const v = customLanguage.trim();
                  if (v) setSelectedLanguages((prev) => toggleIn(prev, v));
                  setCustomLanguage('');
                }}
                className="px-3 py-1.5 border border-[#404040] text-xs font-semibold text-[#F5F5F5] hover:border-[#F5F5F5] cursor-pointer"
              >
                Add
              </button>
            </div>
            <p className="font-mono text-[11px] text-[#9E9E9E]">
              Selected: {selectedLanguages.length ? selectedLanguages.join(', ') : 'none'}
            </p>
            <button
              type="button"
              onClick={() => void handleSavePreferences()}
              disabled={busy}
              className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
            >
              Save preferences
            </button>
          </div>
        )}
      </SectionShell>

      {/* DISCOVERY PREFERENCES (device-level) */}
      <SectionShell
        id="discovery-prefs"
        title="Discovery preferences"
        subtitle="Subgenres, content types, and favourite artists used by the recommendation engine. Stored on this device — genres and languages above are saved to your account."
      >
        <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Favourite subgenres</p>
            {subgenreOptions.length === 0 ? (
              <p className="text-xs text-[#737373]">
                No subgenre taxonomy loaded yet — add child genres in Admin.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {subgenreOptions.map((slug) => (
                  <Chip
                    key={slug}
                    label={slug}
                    active={selectedSubgenres.includes(slug)}
                    onClick={() => setSelectedSubgenres((prev) => toggleIn(prev, slug))}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-[#222222] pt-4">
            <p className="text-sm font-semibold">Preferred content types</p>
            <div className="flex flex-wrap gap-1.5">
              {(Object.entries(CONTENT_TYPE_LABELS) as [ContentType, string][]).map(
                ([value, label]) => (
                  <Chip
                    key={value}
                    label={label}
                    active={selectedContentTypes.includes(value)}
                    onClick={() =>
                      setSelectedContentTypes((prev) =>
                        prev.includes(value)
                          ? prev.filter((v) => v !== value)
                          : [...prev, value]
                      )
                    }
                  />
                )
              )}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#222222] pt-4">
            <p className="text-sm font-semibold">Favourite artists</p>
            <p className="text-[11px] text-[#737373]">
              Pinned artists get a ranking boost. Suggestions come from your own favourites and
              history — tap to pin or unpin.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {artistSuggestions.map((name) => (
                <Chip
                  key={name}
                  label={name}
                  active={favoriteArtists.includes(name)}
                  onClick={() => setFavoriteArtists((prev) => toggleIn(prev, name))}
                />
              ))}
            </div>
            <div className="flex gap-2">
              <label htmlFor="pref-artist" className="sr-only">
                Add favourite artist
              </label>
              <input
                id="pref-artist"
                value={customArtist}
                onChange={(e) => setCustomArtist(e.target.value)}
                placeholder="Add an artist…"
                maxLength={64}
                className="px-3 py-1.5 bg-[#090909] border border-[#303030] text-xs text-[#F5F5F5] w-56"
              />
              <button
                type="button"
                onClick={() => {
                  const v = customArtist.trim();
                  if (v && !favoriteArtists.some((a) => a.toLowerCase() === v.toLowerCase())) {
                    setFavoriteArtists((prev) => [...prev, v]);
                  }
                  setCustomArtist('');
                }}
                className="px-3 py-1.5 border border-[#404040] text-xs font-semibold text-[#F5F5F5] hover:border-[#F5F5F5] cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#222222] pt-4">
            <button
              type="button"
              onClick={handleSaveDiscoveryPrefs}
              className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] cursor-pointer"
            >
              Save discovery preferences
            </button>
            <button
              type="button"
              onClick={() => {
                app.updateRecoPrefs({ onboarded: false });
                setMessage('Onboarding will reappear on the Discover page.');
              }}
              className="px-4 py-2 border border-[#404040] text-xs font-semibold text-[#F5F5F5] hover:border-[#F5F5F5] cursor-pointer"
            >
              Re-run onboarding
            </button>
            <span className="font-mono text-[10px] text-[#737373]">
              {selectedSubgenres.length} subgenres · {selectedContentTypes.length} types ·{' '}
              {favoriteArtists.length} artists
            </span>
          </div>
        </div>
      </SectionShell>

      {/* PLAYBACK PREFERENCES */}
      <SectionShell
        id="playback"
        title="Playback preferences"
        subtitle="Stored locally in this browser — no paid infrastructure involved."
      >
        <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Default volume</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">Applies to authorized native audio.</p>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={player.volume}
                onChange={(e) => player.setVolume(Number(e.target.value))}
                aria-label="Default volume"
                className="range-mono w-36"
              />
              <span className="font-mono text-xs text-[#B3B3B3] tabular-nums w-9 text-right">
                {Math.round(player.volume * 100)}%
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#222222] pt-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Auto-advance queue</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">
                Continue to the next queued track when one ends.
              </p>
            </div>
            <Chip
              label={player.autoAdvance ? 'On' : 'Off'}
              active={player.autoAdvance}
              onClick={() => player.setAutoAdvance(!player.autoAdvance)}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#222222] pt-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Repeat mode</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">
                Off, repeat the queue, or repeat the current track.
              </p>
            </div>
            <div className="flex border border-[#303030]" role="radiogroup" aria-label="Repeat mode">
              {(
                [
                  ['off', 'Off'],
                  ['queue', 'Queue'],
                  ['track', 'Track'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={player.repeatMode === value}
                  onClick={() => player.setRepeatMode(value)}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    player.repeatMode === value
                      ? 'bg-[#F5F5F5] text-[#090909]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#222222] pt-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Shuffle new queues</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">
                Automatically shuffle playlists and lists when they start playing.
              </p>
            </div>
            <Chip
              label={player.shufflePref ? 'On' : 'Off'}
              active={player.shufflePref}
              onClick={() => player.setShufflePref(!player.shufflePref)}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#222222] pt-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Player display</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">
                Auto-open the full-screen player when a track starts, or keep the mini bar.
              </p>
            </div>
            <div className="flex border border-[#303030]" role="radiogroup" aria-label="Player display">
              {(
                [
                  [false, 'Mini bar'],
                  [true, 'Auto full player'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={player.autoExpand === value}
                  onClick={() => player.setAutoExpand(value)}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    player.autoExpand === value
                      ? 'bg-[#F5F5F5] text-[#090909]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#222222] pt-4">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Keyboard controls</p>
              <p className="text-xs text-[#9E9E9E] mt-0.5">
                Space play/pause · ←/→ seek · ↑/↓ volume · M mute · N/P next/previous · Esc minimize.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-widest border border-[#303030] px-2 py-1 text-[#9E9E9E]">
              Enabled
            </span>
          </div>

          <div className="border-t border-[#222222] pt-4 space-y-2">
            <div>
              <p className="text-sm font-semibold text-[#F5F5F5]">Demo catalogue content</p>
              <p className="text-xs text-[#9E9E9E] mt-1 leading-relaxed">
                Clearly labelled local demo entries appear only when the Firestore catalogue is
                empty (Auto). They are never presented as real releases.
              </p>
            </div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Demo content mode">
              {(
                [
                  ['auto', 'Auto (when empty)'],
                  ['on', 'Always show'],
                  ['off', 'Never show'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={app.demoPref === value}
                  onClick={() => app.setDemoPref(value)}
                  className={`px-3.5 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                    app.demoPref === value
                      ? 'border-[#F5F5F5] bg-[#F5F5F5] text-[#090909]'
                      : 'border-[#333333] text-[#B3B3B3] hover:border-[#F5F5F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </SectionShell>

      {/* FIREBASE DIAGNOSTICS */}
      <SectionShell
        id="firebase"
        title="Firebase & Database"
        subtitle="Connection diagnostics and administrator tools."
      >
        <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-5">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-[#8C8C8C]">Project ID</dt>
              <dd className="font-mono text-[#F5F5F5] mt-1">{firebaseProjectId}</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Firestore Database ID</dt>
              <dd className="font-mono text-[#F5F5F5] mt-1 break-all">{firestoreDatabaseId}</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Startup Connection Check</dt>
              <dd className="font-mono text-[#F5F5F5] mt-1">
                {connection
                  ? connection.connected
                    ? `Connected (${connection.latencyMs}ms)`
                    : `Failed: ${connection.error}`
                  : 'Checking…'}
              </dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Billing plan</dt>
              <dd className="font-mono text-[#F5F5F5] mt-1">
                Spark (free) · billing never enabled
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#222222]">
            <button
              type="button"
              onClick={() => void handleRunDiagnostics()}
              disabled={busy}
              className="px-4 py-2 border border-[#F5F5F5] text-[#F5F5F5] text-xs font-semibold hover:bg-[#F5F5F5] hover:text-[#090909] disabled:opacity-50 cursor-pointer"
            >
              Verify read/write
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => void handleSeed()}
                disabled={busy}
                className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
              >
                Seed starter catalog (23 genres + 7 refs)
              </button>
            )}
          </div>

          {diag && (
            <div className="border-t border-[#222222] pt-4 text-xs font-mono text-[#D4D4D4] space-y-1">
              <p>connection: {diag.connectionOk ? 'OK' : 'FAIL'}</p>
              <p>public_read: {diag.publicReadOk ? 'OK' : 'FAIL'}</p>
              <p>active_genres_read: {diag.genresCount}</p>
              <p>approved_tracks_read: {diag.tracksCount}</p>
              <p>
                auth_write_read_delete:{' '}
                {diag.writeRoundTripOk === null
                  ? 'skipped (sign in with verified email to test)'
                  : diag.writeRoundTripOk
                    ? 'OK (cleaned up)'
                    : 'FAIL'}
              </p>
            </div>
          )}
        </div>
      </SectionShell>

      {/* APPLICATION INFO */}
      {/* PROVIDERS */}
      <SectionShell
        id="providers"
        title="Live providers"
        subtitle="Zero-cost music discovery integrations (Audius + YouTube Data API)."
      >
        <ProviderStatusPanel compact />
        <p className="text-[11px] text-[#737373] leading-relaxed">
          Full connection tests, quota details, and import controls live in Admin → Providers.
          Setup guide: PROVIDER_SETUP.md.
        </p>
      </SectionShell>

      <SectionShell id="about" title="Application information" subtitle="arph0nx · ar0x.">
        <div className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-3 text-xs">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <dt className="text-[#8C8C8C]">Application</dt>
              <dd className="text-[#F5F5F5] mt-1 font-semibold">arph0nx — A universe of music.</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Developer</dt>
              <dd className="text-[#F5F5F5] mt-1">ar0x</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Milestone</dt>
              <dd className="text-[#F5F5F5] mt-1">Milestone 1 — functional frontend</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Repository</dt>
              <dd className="mt-1">
                <a
                  href="https://github.com/ar0x1/arph0nx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4 text-[#F5F5F5] hover:text-[#DFDFDF]"
                >
                  github.com/ar0x1/arph0nx
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Design identity</dt>
              <dd className="text-[#F5F5F5] mt-1">Grainy Xerox monochrome anime · editorial B/W</dd>
            </div>
            <div>
              <dt className="text-[#8C8C8C]">Cost policy</dt>
              <dd className="text-[#F5F5F5] mt-1">
                Strict ₹0 budget — Firebase Spark only, no billing, no paid APIs, no Cloud
                Functions, no Storage.
              </dd>
            </div>
          </dl>
          <p className="text-[#9E9E9E] leading-relaxed border-t border-[#222222] pt-3">
            Provider readiness, moderation queue triage, and catalogue management live in the
            <button
              type="button"
              onClick={() => app.navigate('admin')}
              className="underline underline-offset-4 text-[#F5F5F5] hover:text-[#DFDFDF] cursor-pointer mx-1"
            >
              Admin
            </button>
            {app.isAdmin ? 'view.' : 'view (administrators only).'}
          </p>
        </div>
      </SectionShell>
    </div>
  );
}
