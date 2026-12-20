import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../app/appContext';
import {
  adminUpdateTrackModeration,
  listPendingTracks,
} from '../services/trackService';
import { deleteGenre, listAllGenres, upsertGenre } from '../services/genreService';
import { CORE_GENRE_SUGGESTIONS, type GenreSuggestion } from '../providers/genreMapping';
import { deleteArtist, listActiveArtists, upsertArtist } from '../services/artistService';
import {
  listContentReports,
  listModerationQueue,
  listProviderConfigs,
  listSystemSettings,
  updateModerationItem,
  updateReportStatus,
  type SystemSettingRecord,
} from '../services/adminService';
import { runFirestoreVerification, type DiagnosticReport } from '../services/seedService';
import { PROVIDER_ADAPTER_REGISTRY } from '../providers/providerInterfaces';
import { ProviderStatusPanel } from '../components/ProviderStatusPanel';
import { ModerationStatus, ReportStatus, type Artist, type Genre, type Track } from '../types/models';
import { SectionHeader } from '../components/ui/SectionHeader';
import { EmptyState, LoadingState } from '../components/ui/States';
import { CatalogueManager } from '../components/admin/CatalogueManager';
import { DiscoveryDashboard } from '../components/admin/DiscoveryDashboard';

type AdminSection =
  | 'overview'
  | 'discovery'
  | 'submissions'
  | 'moderation'
  | 'genres'
  | 'artists'
  | 'providers'
  | 'system';

const SECTION_LABELS: Array<[AdminSection, string]> = [
  ['overview', 'Catalogue'],
  ['discovery', 'Discovery'],
  ['submissions', 'Submissions'],
  ['moderation', 'Moderation'],
  ['genres', 'Genres'],
  ['artists', 'Artists'],
  ['providers', 'Providers'],
  ['system', 'System'],
];

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-[#262626] bg-[#0F0F0F] p-4">
      <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">{label}</p>
      <p className="text-2xl font-extrabold text-[#F5F5F5] font-display tabular-nums mt-1">{value}</p>
      {hint && <p className="text-[11px] text-[#9E9E9E] mt-1">{hint}</p>}
    </div>
  );
}

export function AdminView() {
  const app = useApp();
  const isAdmin = app.isAdmin;

  const [section, setSection] = useState<AdminSection>('overview');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [pending, setPending] = useState<Track[]>([]);
  const [allGenres, setAllGenres] = useState<Genre[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [queue, setQueue] = useState<Awaited<ReturnType<typeof listModerationQueue>>>([]);
  const [reports, setReports] = useState<Awaited<ReturnType<typeof listContentReports>>>([]);
  const [providerDocs, setProviderDocs] = useState<Awaited<ReturnType<typeof listProviderConfigs>>>(
    []
  );
  const [settingsDocs, setSettingsDocs] = useState<SystemSettingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [diag, setDiag] = useState<DiagnosticReport | null>(null);

  // Genre creation form
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gParent, setGParent] = useState('');
  const [gFeatured, setGFeatured] = useState(false);

  // Artist creation form
  const [aName, setAName] = useState('');
  const [aBio, setABio] = useState('');
  const [aGenres, setAGenres] = useState('');

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    const [pend, genres, artistList, queueItems, reportItems, provDocs, settings] =
      await Promise.all([
        listPendingTracks(30).catch(() => [] as Track[]),
        listAllGenres(100).catch(() => [] as Genre[]),
        listActiveArtists(50).catch(() => [] as Artist[]),
        listModerationQueue(30).catch(() => []),
        listContentReports(30).catch(() => []),
        listProviderConfigs(20).catch(() => []),
        listSystemSettings(20).catch(() => [] as SystemSettingRecord[]),
      ]);
    setPending(pend);
    setAllGenres(genres);
    setArtists(artistList);
    setQueue(queueItems);
    setReports(reportItems);
    setProviderDocs(provDocs);
    setSettingsDocs(settings);
    setLoading(false);
  }, [isAdmin]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  if (!isAdmin) {
    return (
      <section className="border border-[#525252] bg-[#141414] p-8 sm:p-10 max-w-xl space-y-4">
        <ShieldAlert className="w-6 h-6 text-[#F5F5F5]" aria-hidden="true" />
        <h2 className="text-2xl font-bold tracking-tight">Administrator access required</h2>
        <p className="text-sm text-[#B3B3B3] leading-relaxed">
          This area is protected by Firestore Security Rules server-side. Client-side visibility is
          never used as authorization — sign in with an administrator account to continue.
        </p>
        <button
          type="button"
          onClick={app.openAuth}
          className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-sm font-semibold hover:bg-[#DFDFDF] cursor-pointer"
        >
          Sign in
        </button>
      </section>
    );
  }

  const approvePending = async (track: Track) => {
    setBusy(true);
    setMessage(null);
    try {
      await adminUpdateTrackModeration(track.id, ModerationStatus.APPROVED, track.rightsStatus);
      setMessage(`Approved "${track.title}".`);
      await loadAdminData();
      await app.reloadCatalog();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const rejectPending = async (track: Track) => {
    setBusy(true);
    setMessage(null);
    try {
      await adminUpdateTrackModeration(track.id, ModerationStatus.REJECTED, track.rightsStatus);
      setMessage(`Rejected "${track.title}".`);
      await loadAdminData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  const createSuggestedGenre = async (sg: GenreSuggestion) => {
    setBusy(true);
    setMessage(null);
    try {
      await upsertGenre({
        slug: sg.slug,
        name: sg.name,
        description: sg.description,
        parentGenre: sg.parentGenre,
        isFeatured: false,
      });
      setMessage(`Created genre "${sg.name}" (${sg.slug}).`);
      await loadAdminData();
      await app.reloadCatalog();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Genre creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGenre = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const created = await upsertGenre({
        name: gName,
        description: gDesc,
        parentGenre: gParent,
        isFeatured: gFeatured,
        isActive: true,
        sortOrder: 50,
      });
      setGName('');
      setGDesc('');
      setGParent('');
      setGFeatured(false);
      setMessage(`Added genre "${created.name}" (${created.slug}).`);
      await loadAdminData();
      await app.reloadCatalog();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not add genre.');
    } finally {
      setBusy(false);
    }
  };

  const toggleGenreFlag = async (genre: Genre, flag: 'isActive' | 'isFeatured') => {
    setBusy(true);
    setMessage(null);
    try {
      await upsertGenre({
        name: genre.name,
        slug: genre.slug,
        description: genre.description,
        parentGenre: genre.parentGenre,
        categoryImage: genre.categoryImage,
        isFeatured: flag === 'isFeatured' ? !genre.isFeatured : genre.isFeatured,
        isActive: flag === 'isActive' ? !genre.isActive : genre.isActive,
        sortOrder: genre.sortOrder ?? 100,
      });
      await loadAdminData();
      await app.reloadCatalog();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not update genre.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveGenre = async (genre: Genre) => {
    if (!window.confirm(`Delete genre "${genre.name}"? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await deleteGenre(genre.slug);
      setMessage(`Deleted genre "${genre.name}".`);
      await loadAdminData();
      await app.reloadCatalog();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not delete genre.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateArtist = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const id = `artist-${aName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now()
        .toString(36)
        .slice(-4)}`;
      await upsertArtist({
        id,
        name: aName,
        bio: aBio,
        primaryGenres: aGenres
          .split(',')
          .map((s) => s.trim().toLowerCase().replace(/\s+/g, '-'))
          .filter(Boolean),
      });
      setAName('');
      setABio('');
      setAGenres('');
      setMessage(`Artist "${aName}" created.`);
      await loadAdminData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not create artist.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArtist = async (artist: Artist) => {
    if (!window.confirm(`Delete artist "${artist.name}"?`)) return;
    setBusy(true);
    try {
      await deleteArtist(artist.id);
      setMessage(`Deleted artist "${artist.name}".`);
      await loadAdminData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not delete artist.');
    } finally {
      setBusy(false);
    }
  };

  const triageQueue = async (
    itemId: string,
    status: 'in_review' | 'approved' | 'rejected'
  ) => {
    if (!app.user) return;
    setBusy(true);
    try {
      await updateModerationItem(itemId, status, app.user.uid);
      await loadAdminData();
      setMessage(`Queue item marked ${status}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not update queue item.');
    } finally {
      setBusy(false);
    }
  };

  const triageReport = async (reportId: string, status: (typeof ReportStatus)[keyof typeof ReportStatus]) => {
    setBusy(true);
    try {
      await updateReportStatus(reportId, status);
      await loadAdminData();
      setMessage(`Report marked ${status}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not update report.');
    } finally {
      setBusy(false);
    }
  };

  const contentTypeCounts = app.tracks.reduce<Record<string, number>>((acc, t) => {
    acc[t.contentType] = (acc[t.contentType] ?? 0) + 1;
    return acc;
  }, {});

  const openReports = reports.filter((r) => r.status === ReportStatus.OPEN);

  return (
    <div className="space-y-7">
      <div className="border-b border-[#262626] pb-5 space-y-4">
        <SectionHeader
          title="Admin Console"
          subtitle="Catalogue, submissions, moderation, taxonomy, artists, providers, and system status — every action enforced server-side by Firestore Security Rules."
          meta={app.user?.email ?? ''}
        />
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Admin sections">
          {SECTION_LABELS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                section === key
                  ? 'bg-[#F5F5F5] text-[#090909]'
                  : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <p className="text-xs text-[#F5F5F5] border border-[#404040] bg-[#141414] px-4 py-3" role="status">
          {message}
        </p>
      )}

      {loading ? (
        <LoadingState message="Loading admin data…" />
      ) : (
        <>
          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-7">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <StatCard
                  label="Approved loaded"
                  value={String(app.tracks.filter((t) => !t.id.startsWith('demo-')).length)}
                  hint="First page of approved catalogue"
                />
                <StatCard label="Pending submissions" value={String(pending.length)} hint="Awaiting review" />
                <StatCard label="Active genres" value={String(allGenres.filter((g) => g.isActive).length)} hint={`${allGenres.length} total documents`} />
                <StatCard label="Active artists" value={String(artists.length)} hint="In artist registry" />
                <StatCard label="Queue items" value={String(queue.length)} hint="Human review queue" />
                <StatCard label="Open reports" value={String(openReports.length)} hint={`${reports.length} total reports`} />
                <StatCard label="Content types" value={String(Object.keys(contentTypeCounts).length)} hint="Distinct types in loaded page" />
                <StatCard label="Demo entries" value={String(app.tracks.length - app.tracks.filter((t) => !t.id.startsWith('demo-')).length)} hint="Local preview only" />
              </div>

              <CatalogueManager />
            </div>
          )}

          {/* SUBMISSIONS */}
          {section === 'submissions' && (
            <div className="space-y-4">
              <SectionHeader
                as="h3"
                title="Track submissions"
                subtitle="Creator submissions arrive as pending + unverified. Approval is an explicit admin action; self-approval is impossible under the security rules."
                meta={`${pending.length} pending`}
              />
              {pending.length === 0 ? (
                <EmptyState message="No pending submissions." />
              ) : (
                <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                  {pending.map((t) => (
                    <div key={t.id} className="py-4 px-1 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F5F5F5]">{t.title}</p>
                          <p className="text-xs text-[#9E9E9E] mt-0.5">
                            {t.artistName} · {t.primaryGenre} · {t.language} · {t.contentType}
                          </p>
                          <p className="font-mono text-[10px] text-[#737373] mt-1 break-all">
                            {t.originalSourceUrl}
                          </p>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void approvePending(t)}
                            className="px-3.5 py-1.5 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void rejectPending(t)}
                            className="px-3.5 py-1.5 border border-[#404040] text-[#F5F5F5] text-xs font-semibold hover:border-[#F5F5F5] disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MODERATION */}
          {section === 'moderation' && (
            <div className="space-y-8">
              <div className="space-y-4">
                <SectionHeader as="h3" title="Moderation queue" meta={`${queue.length} items`} />
                {queue.length === 0 ? (
                  <EmptyState message="No items in the human review queue." />
                ) : (
                  <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                    {queue.map((item) => (
                      <div key={item.id} className="py-3.5 px-1 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-[#F5F5F5] font-mono">{item.trackId}</p>
                          <p className="text-xs text-[#9E9E9E] mt-0.5 truncate">
                            {item.reason} · confidence {(item.aiConfidence ?? 0).toFixed(2)} ·{' '}
                            {item.status}
                          </p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          {(['in_review', 'approved', 'rejected'] as const).map((s) => (
                            <button
                              key={s}
                              type="button"
                              disabled={busy || item.status === s}
                              onClick={() => void triageQueue(item.id, s)}
                              className="px-2.5 py-1 border border-[#333333] text-[10px] font-mono uppercase tracking-wider text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] disabled:opacity-40 cursor-pointer"
                            >
                              {s.replace('_', ' ')}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <SectionHeader as="h3" title="Content reports" meta={`${reports.length} total · ${openReports.length} open`} />
                {reports.length === 0 ? (
                  <EmptyState message="No content reports filed." />
                ) : (
                  <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                    {reports.map((r) => (
                      <div key={r.id} className="py-3.5 px-1 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-[#F5F5F5] font-mono truncate">{r.trackId}</p>
                          <p className="text-xs text-[#9E9E9E] mt-0.5">
                            {r.category} · {r.status} · {r.details.slice(0, 80)}
                          </p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          {([ReportStatus.REVIEWING, ReportStatus.RESOLVED, ReportStatus.DISMISSED] as const).map(
                            (s) => (
                              <button
                                key={s}
                                type="button"
                                disabled={busy || r.status === s}
                                onClick={() => void triageReport(r.id, s)}
                                className="px-2.5 py-1 border border-[#333333] text-[10px] font-mono uppercase tracking-wider text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] disabled:opacity-40 cursor-pointer"
                              >
                                {s}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* GENRES */}
          {section === 'genres' && (
            <div className="space-y-7">
              {/* Milestone 3 suggested taxonomy (create missing genres in one click) */}
              {(() => {
                const existing = new Set(allGenres.map((g) => g.slug));
                const missing = CORE_GENRE_SUGGESTIONS.filter((sg) => !existing.has(sg.slug));
                return missing.length > 0 ? (
                  <div className="border border-[#262626] bg-[#0F0F0F] p-5 space-y-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#F5F5F5]">
                        Suggested taxonomy ({missing.length} missing)
                      </h3>
                      <p className="text-[11px] text-[#9E9E9E] mt-1 leading-relaxed">
                        Milestone 3 genre list — flagship Phonk family plus additional legitimate
                        music genres. Click to create a Firestore genre document (existing genres
                        are never overwritten).
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {missing.map((sg) => (
                        <button
                          key={sg.slug}
                          type="button"
                          disabled={busy}
                          title={sg.description}
                          onClick={() => void createSuggestedGenre(sg)}
                          className="px-2.5 py-1.5 border border-[#333333] text-[11px] text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5] font-mono uppercase tracking-wider cursor-pointer disabled:opacity-50"
                        >
                          + {sg.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#8FE0AC]">
                    ✓ All Milestone 3 suggested genres exist in the taxonomy.
                  </p>
                );
              })()}

              <form onSubmit={handleCreateGenre} className="max-w-2xl border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
                <h3 className="text-lg font-bold">Add dynamic genre</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="Genre name (e.g. Wave)"
                    aria-label="Genre name"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                  <input
                    value={gParent}
                    onChange={(e) => setGParent(e.target.value)}
                    placeholder="Parent slug (optional)"
                    aria-label="Parent genre slug"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                </div>
                <input
                  required
                  value={gDesc}
                  onChange={(e) => setGDesc(e.target.value)}
                  placeholder="Short description"
                  aria-label="Genre description"
                  className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                />
                <label className="flex items-center gap-2 text-xs text-[#B3B3B3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gFeatured}
                    onChange={(e) => setGFeatured(e.target.checked)}
                    className="accent-[#F5F5F5]"
                  />
                  Mark as featured genre
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
                >
                  Save genre to Firestore
                </button>
              </form>

              <div className="space-y-3">
                <SectionHeader as="h3" title="Genre management" meta={`${allGenres.length} documents`} />
                <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                  {allGenres.map((g) => (
                    <div key={g.id} className="py-3 px-1 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F5F5F5]">
                          {g.name} <span className="font-mono text-[10px] text-[#737373]">{g.slug}</span>
                        </p>
                        <p className="text-[11px] text-[#9E9E9E] truncate max-w-md">
                          {g.description}
                          {g.parentGenre ? ` · parent: ${g.parentGenre}` : ''}
                        </p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleGenreFlag(g, 'isActive')}
                          className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer disabled:opacity-40 ${
                            g.isActive
                              ? 'border-[#F5F5F5] text-[#F5F5F5]'
                              : 'border-[#333333] text-[#737373]'
                          }`}
                        >
                          {g.isActive ? 'active' : 'inactive'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleGenreFlag(g, 'isFeatured')}
                          className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer disabled:opacity-40 ${
                            g.isFeatured
                              ? 'border-[#F5F5F5] text-[#F5F5F5]'
                              : 'border-[#333333] text-[#737373]'
                          }`}
                        >
                          {g.isFeatured ? 'featured' : 'standard'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveGenre(g)}
                          aria-label={`Delete genre ${g.name}`}
                          className="p-1.5 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer disabled:opacity-40"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ARTISTS */}
          {section === 'artists' && (
            <div className="space-y-7">
              <form onSubmit={handleCreateArtist} className="max-w-2xl border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
                <h3 className="text-lg font-bold">Add artist / edit creator</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={aName}
                    onChange={(e) => setAName(e.target.value)}
                    placeholder="Artist name"
                    aria-label="Artist name"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                  <input
                    value={aGenres}
                    onChange={(e) => setAGenres(e.target.value)}
                    placeholder="Genres (comma slugs)"
                    aria-label="Artist genres"
                    className="px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                  />
                </div>
                <textarea
                  rows={3}
                  value={aBio}
                  onChange={(e) => setABio(e.target.value)}
                  placeholder="Short bio"
                  aria-label="Artist bio"
                  className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#F5F5F5] text-[#090909] text-xs font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
                >
                  Save artist
                </button>
              </form>

              <div className="space-y-3">
                <SectionHeader as="h3" title="Artist management" meta={`${artists.length} active`} />
                <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                  {artists.length === 0 ? (
                    <p className="py-8 text-sm text-[#A3A3A3]">No active artists yet.</p>
                  ) : (
                    artists.map((a) => (
                      <div key={a.id} className="py-3 px-1 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                            {a.name}{' '}
                            {a.isVerified && (
                              <span className="font-mono text-[9px] uppercase tracking-widest border border-[#333333] px-1 ml-1">
                                verified
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#9E9E9E] truncate">
                            {a.primaryGenres.join(', ') || 'no genres'} · {a.trackIds.length} tracks
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteArtist(a)}
                          aria-label={`Delete artist ${a.name}`}
                          className="p-2 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer disabled:opacity-40"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PROVIDERS */}
          {/* DISCOVERY */}
          {section === 'discovery' && (
            <DiscoveryDashboard onOpenSection={(s) => setSection(s)} />
          )}

          {section === 'providers' && (
            <div className="space-y-7">
              <div className="space-y-3">
                <SectionHeader
                  as="h3"
                  title="Live provider status"
                  subtitle="Audius + YouTube connection state, quota usage, and manual connection tests. No credential values are ever displayed."
                />
                <ProviderStatusPanel />
                <p className="text-[11px] text-[#737373] leading-relaxed border-t border-[#1F1F1F] pt-3">
                  Discovery items imported from providers land in the catalogue as{' '}
                  <span className="font-mono text-[#B3B3B3]">pending</span> entries — approve or
                  reject them under Catalogue using the existing moderation permissions. Nothing is
                  ever auto-published or bulk-imported.
                </p>
              </div>

              <div className="space-y-3">
                <SectionHeader
                  as="h3"
                  title="Adapter registry"
                  subtitle="Adapter contract — read-only integrations; nothing paid is enabled."
                />
                <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                  {PROVIDER_ADAPTER_REGISTRY.map((provider) => (
                    <div key={provider.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#F5F5F5]">{provider.displayName}</p>
                        <p className="text-xs text-[#9E9E9E] mt-1 max-w-xl leading-relaxed">
                          {provider.notes}
                        </p>
                      </div>
                      <span className="font-mono text-xs text-[#B3B3B3] shrink-0">{provider.status}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <SectionHeader as="h3" title="Provider registry documents" meta={`${providerDocs.length} in /providers`} />
                {providerDocs.length === 0 ? (
                  <EmptyState message="No /providers documents yet — the adapter registry above is the source of truth until providers are provisioned." />
                ) : (
                  <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                    {providerDocs.map((p) => (
                      <div key={p.id} className="py-3 px-1 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm text-[#F5F5F5]">{p.name}</p>
                          <p className="text-[11px] text-[#9E9E9E] font-mono">
                            {p.status} · native={String(p.supportsNativeAudio)} · embed=
                            {String(p.supportsEmbed)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SYSTEM */}
          {section === 'system' && (
            <div className="space-y-7">
              <div className="space-y-3">
                <SectionHeader as="h3" title="System status" />
                <div className="border border-[#262626] bg-[#0F0F0F] p-6">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <dt className="text-[#8C8C8C]">Firestore connection</dt>
                      <dd className="font-mono text-[#F5F5F5] mt-1">
                        {app.connection
                          ? app.connection.connected
                            ? `OK (${app.connection.latencyMs}ms)`
                            : `FAIL — ${app.connection.error}`
                          : 'Checking…'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#8C8C8C]">Catalogue load</dt>
                      <dd className="font-mono text-[#F5F5F5] mt-1">
                        {app.loadingCatalog ? 'loading…' : `${app.tracks.length} rows · ${app.catalogError ? 'error' : 'ok'}`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#8C8C8C]">Demo content</dt>
                      <dd className="font-mono text-[#F5F5F5] mt-1">
                        {app.demoEnabled ? `enabled (${app.demoPref})` : 'disabled'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#8C8C8C]">System settings docs</dt>
                      <dd className="font-mono text-[#F5F5F5] mt-1">{settingsDocs.length} loaded</dd>
                    </div>
                  </dl>

                  <div className="border-t border-[#222222] pt-4 mt-4">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void runFirestoreVerification(app.user?.uid, app.user?.emailVerified)
                          .then((report) => {
                            setDiag(report);
                            setMessage(report.publicReadOk ? 'Verification finished.' : report.error || 'Verification failed.');
                          })
                          .catch((err: unknown) =>
                            setMessage(err instanceof Error ? err.message : 'Verification failed.')
                          )
                          .finally(() => setBusy(false));
                      }}
                      className="px-4 py-2 border border-[#F5F5F5] text-[#F5F5F5] text-xs font-semibold hover:bg-[#F5F5F5] hover:text-[#090909] disabled:opacity-50 cursor-pointer"
                    >
                      Run Firestore verification
                    </button>
                  </div>

                  {diag && (
                    <div className="border-t border-[#222222] pt-4 mt-4 text-xs font-mono text-[#D4D4D4] space-y-1">
                      <p>connection: {diag.connectionOk ? 'OK' : 'FAIL'}</p>
                      <p>public_read: {diag.publicReadOk ? 'OK' : 'FAIL'}</p>
                      <p>active_genres_read: {diag.genresCount}</p>
                      <p>approved_tracks_read: {diag.tracksCount}</p>
                      <p>
                        auth_write_read_delete:{' '}
                        {diag.writeRoundTripOk === null
                          ? 'skipped'
                          : diag.writeRoundTripOk
                            ? 'OK'
                            : 'FAIL'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {settingsDocs.length > 0 && (
                <div className="space-y-3">
                  <SectionHeader as="h3" title="Platform settings" />
                  <div className="border-t border-[#262626] divide-y divide-[#1F1F1F]">
                    {settingsDocs.map((s) => (
                      <div key={s.id} className="py-3 px-1">
                        <p className="text-sm text-[#F5F5F5] font-mono">{s.key ?? s.id}</p>
                        <p className="text-[11px] text-[#9E9E9E] break-all">
                          {typeof s.value === 'string' ? s.value : JSON.stringify(s.value)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
