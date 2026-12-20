import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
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
import { PROVIDER_ADAPTER_REGISTRY } from '../providers/providerInterfaces';
import type { UserProfile } from '../types/models';

interface SettingsViewProps {
  user: User | null;
  profile: UserProfile | null;
  connection: ConnectionCheckResult | null;
  onRequireAuth: () => void;
  onCatalogUpdated: () => Promise<void>;
  onProfileUpdated: () => Promise<void>;
}

export function SettingsView({
  user,
  profile,
  connection,
  onRequireAuth,
  onCatalogUpdated,
  onProfileUpdated,
}: SettingsViewProps) {
  const isAdmin = isBootstrappedAdmin(user);
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [prefGenres, setPrefGenres] = useState((profile?.preferredGenres || ['phonk']).join(', '));
  const [prefLangs, setPrefLangs] = useState((profile?.preferredLanguages || ['English']).join(', '));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [diag, setDiag] = useState<DiagnosticReport | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    setMessage(null);
    try {
      await updateUserProfile(user.uid, {
        displayName,
        preferredGenres: prefGenres.split(',').map((s) => s.trim()).filter(Boolean),
        preferredLanguages: prefLangs.split(',').map((s) => s.trim()).filter(Boolean),
      });
      await onProfileUpdated();
      setMessage('Profile preferences saved to Firestore.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to save profile.');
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
      await onCatalogUpdated();
      setMessage(
        `Seeded ${res.genresWritten} genres, ${res.artistsWritten} artists, and ${res.tracksWritten} reference entries.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Seeding failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-10 max-w-4xl">
      <div className="border-b border-[#262626] pb-5">
        <h2 className="text-3xl font-bold tracking-tight">Settings</h2>
        <p className="text-sm text-[#A3A3A3] mt-1">
          Account preferences, Firebase connection details, provider readiness, and verification tools.
        </p>
      </div>

      {message && (
        <p className="text-xs text-[#F5F5F5] border border-[#404040] bg-[#141414] px-4 py-3">
          {message}
        </p>
      )}

      {/* Account section */}
      <div className="space-y-4">
        <h3 className="text-lg font-bold">Account</h3>
        {!user ? (
          <div className="border border-[#262626] bg-[#0F0F0F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[#A3A3A3]">Browsing anonymously with read-only public access.</p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-4 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] whitespace-nowrap cursor-pointer"
            >
              Sign in
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveProfile} className="border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              <div>
                <p className="text-xs text-[#A3A3A3] mb-1">Signed-in email</p>
                <p className="px-3 py-2 bg-[#090909] border border-[#222222] text-sm text-[#B3B3B3] truncate">
                  {user.email} · {user.emailVerified ? 'verified' : 'unverified'}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="set-genres" className="block text-xs text-[#A3A3A3] mb-1">
                  Preferred genres (comma-separated slugs)
                </label>
                <input
                  id="set-genres"
                  value={prefGenres}
                  onChange={(e) => setPrefGenres(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                />
              </div>
              <div>
                <label htmlFor="set-langs" className="block text-xs text-[#A3A3A3] mb-1">
                  Preferred languages
                </label>
                <input
                  id="set-langs"
                  value={prefLangs}
                  onChange={(e) => setPrefLangs(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
              >
                Save preferences
              </button>
              <button
                type="button"
                onClick={() => logout()}
                className="px-5 py-2 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] cursor-pointer"
              >
                Sign out
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Firebase Foundation */}
      <div className="space-y-4">
        <h3 className="text-lg font-bold">Firebase & Database</h3>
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
              <dt className="text-[#8C8C8C]">Role Access</dt>
              <dd className="font-mono text-[#F5F5F5] mt-1">
                {isAdmin ? 'Verified admin' : user ? 'Standard listener' : 'Public guest'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#222222]">
            <button
              type="button"
              onClick={handleRunDiagnostics}
              disabled={busy}
              className="px-4 py-2 border border-[#F5F5F5] text-[#F5F5F5] text-xs font-semibold hover:bg-[#F5F5F5] hover:text-[#090909] disabled:opacity-50 cursor-pointer"
            >
              Verify read/write
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={handleSeed}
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
      </div>

      {/* Music Provider Registry */}
      <div className="space-y-4">
        <h3 className="text-lg font-bold">Provider Architecture</h3>
        <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
          {PROVIDER_ADAPTER_REGISTRY.map((provider) => (
            <div key={provider.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#F5F5F5]">{provider.displayName}</p>
                <p className="text-xs text-[#9E9E9E] mt-1 max-w-xl leading-relaxed">{provider.notes}</p>
              </div>
              <span className="font-mono text-xs text-[#B3B3B3] shrink-0">
                {provider.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
