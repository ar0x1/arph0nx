import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ListPlus, Pencil, Play, Trash2 } from 'lucide-react';
import { useApp } from '../app/appContext';
import { usePlayer } from '../player/playerContext';
import {
  CONTENT_TYPE_LABELS,
  ContentType,
  PlaylistVisibility,
  type Favorite,
  type Playlist,
  type Track,
} from '../types/models';
import { resendVerificationEmail } from '../services/authService';
import {
  createPlaylist,
  deletePlaylist,
  removeTrackFromPlaylist,
  reorderPlaylistTracks,
  updatePlaylistMetadata,
} from '../services/playlistService';
import { submitTrackForReview, getTrackById } from '../services/trackService';
import { removeFavorite } from '../services/favoriteService';
import { clearListeningHistory, deleteHistoryEntry } from '../services/historyService';
import { SectionHeader } from '../components/ui/SectionHeader';
import { EmptyState } from '../components/ui/States';
import { TrackList } from '../components/TrackList';

type Tab = 'favorites' | 'playlists' | 'history' | 'submit';

interface ResolvedFavorite {
  fav: Favorite;
  track: Track | null;
}

function resolveTrack(trackId: string, catalog: Track[]): Promise<Track | null> {
  const inCatalog = catalog.find((t) => t.id === trackId);
  if (inCatalog) return Promise.resolve(inCatalog);
  return getTrackById(trackId).catch(() => null);
}

export function LibraryView() {
  const app = useApp();
  const player = usePlayer();

  const [tab, setTab] = useState<Tab>('favorites');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Playlist form
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [playlistDesc, setPlaylistDesc] = useState('');
  const [playlistVisibility, setPlaylistVisibility] = useState<PlaylistVisibility>(
    PlaylistVisibility.PRIVATE
  );
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  // Playlist metadata editing (rename / description / visibility)
  const [editingPlaylist, setEditingPlaylist] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editVisibility, setEditVisibility] = useState<PlaylistVisibility>(PlaylistVisibility.PRIVATE);

  // Submission form
  const [subTitle, setSubTitle] = useState('');
  const [subArtist, setSubArtist] = useState('');
  const [subGenre, setSubGenre] = useState('phonk');
  const [subLang, setSubLang] = useState('English');
  const [subType, setSubType] = useState<ContentType>(ContentType.AUDIO_TRACK);
  const [subUrl, setSubUrl] = useState('');

  const user = app.user;

  // Resolve favorites into playable catalogue tracks.
  const [resolvedFavs, setResolvedFavs] = useState<ResolvedFavorite[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!user || app.favorites.length === 0) {
      setResolvedFavs([]);
      return undefined;
    }
    void Promise.all(
      app.favorites.map(async (fav): Promise<ResolvedFavorite> => ({
        fav,
        track: await resolveTrack(fav.trackId, app.tracks),
      }))
    ).then((rows) => {
      if (!cancelled) setResolvedFavs(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [app.favorites, app.tracks, user]);

  // Resolve selected playlist track ids.
  const selectedPlaylist = useMemo(
    () => app.playlists.find((p) => p.playlistId === selectedPlaylistId) ?? null,
    [app.playlists, selectedPlaylistId]
  );

  useEffect(() => {
    let cancelled = false;
    if (!selectedPlaylist) {
      setPlaylistTracks([]);
      return undefined;
    }
    setPlaylistLoading(true);
    void Promise.all(selectedPlaylist.trackIds.map((id) => resolveTrack(id, app.tracks)))
      .then((rows) => {
        if (!cancelled) setPlaylistTracks(rows.filter((t): t is Track => t !== null));
      })
      .finally(() => {
        if (!cancelled) setPlaylistLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlaylist, app.tracks]);

  if (!user) {
    return (
      <section className="border border-[#2F2A26] bg-[#141312] p-8 sm:p-10 max-w-xl space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">Your Library</h2>
        <p className="text-sm text-[#A7A094] leading-relaxed">
          Sign in to save favorites, build playlists, track listening history, and submit music
          entries to the moderation queue. Public discovery stays open without an account.
        </p>
        <button
          type="button"
          onClick={app.openAuth}
          className="px-5 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] transition-colors cursor-pointer"
        >
          Sign in to continue
        </button>
      </section>
    );
  }

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await createPlaylist(user.uid, {
        title: playlistTitle,
        description: playlistDesc,
        visibility: playlistVisibility,
      });
      setPlaylistTitle('');
      setPlaylistDesc('');
      setFeedback('Playlist saved to Firestore.');
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create playlist.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlaylist = async (playlist: Playlist) => {
    if (!window.confirm(`Delete playlist "${playlist.title}"?`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      await deletePlaylist(playlist.playlistId);
      if (selectedPlaylistId === playlist.playlistId) setSelectedPlaylistId(null);
      setFeedback('Playlist removed.');
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to delete playlist.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFromPlaylist = async (trackId: string) => {
    if (!selectedPlaylist) return;
    setBusy(true);
    try {
      await removeTrackFromPlaylist(selectedPlaylist.playlistId, trackId);
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not remove track.');
    } finally {
      setBusy(false);
    }
  };

  const handleReorderTrack = async (trackId: string, dir: -1 | 1) => {
    if (!selectedPlaylist) return;
    const ids = [...selectedPlaylist.trackIds];
    const idx = ids.indexOf(trackId);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= ids.length) return;
    setBusy(true);
    setFeedback(null);
    try {
      const tmp = ids[idx];
      ids[idx] = ids[target];
      ids[target] = tmp;
      await reorderPlaylistTracks(selectedPlaylist.playlistId, ids);
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not reorder tracks.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlaylistMeta = async () => {
    if (!selectedPlaylist) return;
    setBusy(true);
    setFeedback(null);
    try {
      await updatePlaylistMetadata(selectedPlaylist.playlistId, {
        title: editTitle,
        description: editDesc,
        visibility: editVisibility,
      });
      setEditingPlaylist(false);
      setFeedback('Playlist updated in Firestore.');
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update playlist.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearHistory = async () => {
    if (!window.confirm('Clear your entire listening history?')) return;
    setBusy(true);
    setFeedback(null);
    try {
      const cleared = await clearListeningHistory(user.uid);
      setFeedback(`Cleared ${cleared} history entr${cleared === 1 ? 'y' : 'ies'}.`);
      await app.refreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not clear history.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitTrack = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const created = await submitTrackForReview(user.uid, {
        title: subTitle,
        artistName: subArtist,
        primaryGenre: subGenre,
        language: subLang,
        contentType: subType,
        originalSourceUrl: subUrl,
      });
      setSubTitle('');
      setSubArtist('');
      setSubUrl('');
      setFeedback(
        `Submitted "${created.title}" as pending and unverified. An administrator must approve it before it appears publicly.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlayHistory = async (trackId: string) => {
    const inCatalog = app.tracks.find((t) => t.id === trackId);
    if (inCatalog) {
      player.playTrack(inCatalog, { source: 'Library history' });
      return;
    }
    const resolved = await resolveTrack(trackId, app.tracks);
    if (resolved) {
      player.playTrack(resolved, { source: 'Library history' });
    } else {
      app.notify('That track is no longer in the catalogue.');
    }
  };

  const resolvedFavTracks = resolvedFavs
    .map((r) => r.track)
    .filter((t): t is Track => t !== null);
  const unresolvedFavs = resolvedFavs.filter((r) => r.track === null);

  const tabs: Array<[Tab, string]> = [
    ['favorites', `Saved (${app.favorites.length})`],
    ['playlists', `Playlists (${app.playlists.length})`],
    ['history', `History (${app.history.length})`],
    ['submit', 'Submit Music'],
  ];

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#2F2A26] pb-5">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Library</h2>
          <p className="text-sm text-[#A7A094] mt-1">
            {user.displayName || user.email} · favorites, playlists, and listening history synced to
            Firestore
          </p>
        </div>

        <div className="flex flex-wrap gap-1 border border-[#2F2A26] p-1" role="tablist" aria-label="Library sections">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setFeedback(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === key ? 'bg-[#F4F0E7] text-[#0C0B0A]' : 'text-[#A7A094] hover:text-[#F4F0E7]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!user.emailVerified && (
        <div className="border border-[#5B554F] bg-[#1A1817] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#E9E3D8]">
            Your email is not yet verified. Firestore Security Rules require verified email accounts
            for writes.
          </p>
          <button
            type="button"
            onClick={() =>
              resendVerificationEmail(user)
                .then(() => setFeedback('Verification email sent.'))
                .catch(() => setFeedback('Could not send verification email.'))
            }
            className="px-4 py-1.5 text-xs font-semibold border border-[#F4F0E7] text-[#F4F0E7] hover:bg-[#F4F0E7] hover:text-[#0C0B0A] whitespace-nowrap cursor-pointer"
          >
            Resend verification
          </button>
        </div>
      )}

      {feedback && (
        <p className="text-xs text-[#F4F0E7] border border-[#48423F] bg-[#1A1817] px-4 py-3">
          {feedback}
        </p>
      )}

      {/* FAVORITES / SAVED TRACKS */}
      {tab === 'favorites' && (
        <div className="space-y-5">
          <SectionHeader
            as="h3"
            title="Favorites & saved tracks"
            subtitle="Hearted entries resolved to full catalogue records so they stay playable."
          />
          {app.favorites.length === 0 ? (
            <EmptyState message="No favorites saved yet. Use the heart button on any catalog entry." />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={resolvedFavTracks.length === 0}
                  onClick={() =>
                    resolvedFavTracks.length > 0 &&
                    player.playQueue(resolvedFavTracks, 0, 'Favorites')
                  }
                  className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                >
                  Play favorites
                </button>
                <button
                  type="button"
                  disabled={resolvedFavTracks.length === 0}
                  onClick={() => {
                    const added = player.addToQueue(resolvedFavTracks);
                    app.notify(
                      added > 0 ? `Added ${added} favorite${added === 1 ? '' : 's'} to queue.` : 'Nothing to queue.'
                    );
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" aria-hidden="true" /> Add all to queue
                </button>
              </div>
              <TrackList
                tracks={resolvedFavTracks}
                currentTrackId={player.currentTrack?.id ?? null}
                isPlaying={player.isPlaying}
                favoriteIds={app.favoriteIds}
                onPlay={(t) => player.playTrack(t, { queue: resolvedFavTracks, source: 'Favorites' })}
                onToggleFavorite={(t) => void app.toggleFavorite(t)}
                onAddToPlaylist={(t) => app.setAddToPlaylistTrack(t)}
                emptyMessage="Resolving saved tracks…"
              />
              {unresolvedFavs.length > 0 && (
                <div className="border border-[#2F2A26] divide-y divide-[#242221]">
                  <p className="px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-[#7A746C] bg-[#131211]">
                    No longer in catalogue
                  </p>
                  {unresolvedFavs.map(({ fav }) => (
                    <div key={fav.id} className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm text-[#B6AFA2] truncate">{fav.title || fav.trackId}</p>
                        <p className="text-xs text-[#7A746C]">{fav.artistName || 'Unknown artist'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeFavorite(user.uid, fav.trackId);
                          await app.refreshLibrary();
                        }}
                        aria-label={`Remove ${fav.title || fav.trackId}`}
                        className="p-2 text-[#908981] hover:text-[#F4F0E7] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* PLAYLISTS */}
      {tab === 'playlists' && (
        <div className="space-y-6">
          {!selectedPlaylist ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <form onSubmit={handleCreatePlaylist} className="lg:col-span-5 border border-[#2F2A26] bg-[#141312] p-6 space-y-4 h-fit">
                <h3 className="text-lg font-bold">Create playlist</h3>
                <div>
                  <label htmlFor="pl-title" className="block text-xs text-[#A7A094] mb-1">
                    Title
                  </label>
                  <input
                    id="pl-title"
                    required
                    maxLength={120}
                    value={playlistTitle}
                    onChange={(e) => setPlaylistTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                    placeholder="Late Night Drift"
                  />
                </div>
                <div>
                  <label htmlFor="pl-desc" className="block text-xs text-[#A7A094] mb-1">
                    Description
                  </label>
                  <textarea
                    id="pl-desc"
                    rows={2}
                    maxLength={500}
                    value={playlistDesc}
                    onChange={(e) => setPlaylistDesc(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                    placeholder="Optional note"
                  />
                </div>
                <div>
                  <label htmlFor="pl-vis" className="block text-xs text-[#A7A094] mb-1">
                    Visibility
                  </label>
                  <select
                    id="pl-vis"
                    value={playlistVisibility}
                    onChange={(e) => setPlaylistVisibility(e.target.value as PlaylistVisibility)}
                    className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                  >
                    <option value={PlaylistVisibility.PRIVATE}>Private</option>
                    <option value={PlaylistVisibility.UNLISTED}>Unlisted</option>
                    <option value={PlaylistVisibility.PUBLIC}>Public</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                >
                  Save playlist
                </button>
              </form>

              <div className="lg:col-span-7 divide-y divide-[#242221] border-t border-[#2F2A26]">
                {app.playlists.length === 0 ? (
                  <p className="py-10 text-sm text-[#A7A094]">
                    No playlists created yet. Add tracks from any list with the + button.
                  </p>
                ) : (
                  app.playlists.map((pl) => (
                    <div key={pl.playlistId} className="flex items-start justify-between gap-4 py-4 px-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.playlistId)}
                        className="min-w-0 text-left flex-1 cursor-pointer group"
                      >
                        <p className="text-sm font-semibold text-[#F4F0E7] group-hover:underline truncate">
                          {pl.title}
                        </p>
                        <p className="text-xs text-[#A29B8F] mt-0.5">
                          {pl.visibility} · <span className="font-mono tabular-nums">{pl.trackIds.length}</span> tracks
                        </p>
                        {pl.description && (
                          <p className="text-xs text-[#B6AFA2] mt-1.5 max-w-md">{pl.description}</p>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(pl.playlistId)}
                          aria-label={`Open playlist ${pl.title}`}
                          className="p-2 text-[#908981] hover:text-[#F4F0E7] cursor-pointer"
                        >
                          <Play className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePlaylist(pl)}
                          aria-label={`Delete playlist ${pl.title}`}
                          className="p-2 text-[#908981] hover:text-[#F4F0E7] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPlaylistId(null)}
                  className="flex items-center gap-1.5 text-xs font-semibold text-[#D8D1C4] hover:text-[#F4F0E7] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> All playlists
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={playlistTracks.length === 0}
                    onClick={() =>
                      playlistTracks.length > 0 &&
                      player.playQueue(playlistTracks, 0, `Playlist · ${selectedPlaylist.title}`)
                    }
                    className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                  >
                    Play all
                  </button>
                  <button
                    type="button"
                    disabled={playlistTracks.length === 0}
                    onClick={() => {
                      const added = player.addToQueue(playlistTracks);
                      app.notify(
                        added > 0
                          ? `Added ${added} track${added === 1 ? '' : 's'} to queue.`
                          : 'Nothing to queue.'
                      );
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" aria-hidden="true" /> Add to queue
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditTitle(selectedPlaylist.title);
                      setEditDesc(selectedPlaylist.description);
                      setEditVisibility(selectedPlaylist.visibility);
                      setEditingPlaylist((v) => !v);
                    }}
                    aria-expanded={editingPlaylist}
                    className="flex items-center gap-1.5 px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePlaylist(selectedPlaylist)}
                    className="px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {editingPlaylist && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSavePlaylistMeta();
                  }}
                  className="border border-[#2F2A26] bg-[#141312] p-4 space-y-3"
                >
                  <p className="font-mono text-[10px] uppercase tracking-widest text-[#7A746C]">
                    Edit playlist details
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pl-edit-title" className="block text-xs text-[#A7A094] mb-1">
                        Title
                      </label>
                      <input
                        id="pl-edit-title"
                        required
                        maxLength={120}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                      />
                    </div>
                    <div>
                      <label htmlFor="pl-edit-vis" className="block text-xs text-[#A7A094] mb-1">
                        Visibility
                      </label>
                      <select
                        id="pl-edit-vis"
                        value={editVisibility}
                        onChange={(e) => setEditVisibility(e.target.value as PlaylistVisibility)}
                        className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                      >
                        <option value={PlaylistVisibility.PRIVATE}>Private</option>
                        <option value={PlaylistVisibility.UNLISTED}>Unlisted</option>
                        <option value={PlaylistVisibility.PUBLIC}>Public</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pl-edit-desc" className="block text-xs text-[#A7A094] mb-1">
                      Description
                    </label>
                    <textarea
                      id="pl-edit-desc"
                      rows={2}
                      maxLength={500}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
                    >
                      Save changes
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPlaylist(false)}
                      className="px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <SectionHeader
                as="h3"
                title={selectedPlaylist.title}
                subtitle={selectedPlaylist.description || undefined}
                meta={`${selectedPlaylist.trackIds.length} track${selectedPlaylist.trackIds.length === 1 ? '' : 's'} · ${selectedPlaylist.visibility}`}
              />

              {playlistLoading ? (
                <p className="text-xs text-[#7A746C] font-mono">Resolving playlist tracks…</p>
              ) : playlistTracks.length === 0 ? (
                <EmptyState message="This playlist is empty. Use the + button on any track list to add music." />
              ) : (
                <TrackList
                  tracks={playlistTracks}
                  currentTrackId={player.currentTrack?.id ?? null}
                  isPlaying={player.isPlaying}
                  favoriteIds={app.favoriteIds}
                  onPlay={(t) =>
                    player.playTrack(t, { queue: playlistTracks, source: `Playlist · ${selectedPlaylist.title}` })
                  }
                  onToggleFavorite={(t) => void app.toggleFavorite(t)}
                  emptyMessage="This playlist is empty."
                />
              )}

              {playlistTracks.length > 0 && (
                <div className="divide-y divide-[#242221] border-t border-[#2F2A26]">
                  <p className="px-1 py-2 font-mono text-[10px] uppercase tracking-widest text-[#7A746C]">
                    Manage tracks
                  </p>
                  {playlistTracks.map((t, manageIdx) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 px-1 py-2.5">
                      <span className="text-xs text-[#B6AFA2] truncate">
                        <span className="font-mono text-[10px] text-[#7A746C] tabular-nums mr-2">
                          {String(manageIdx + 1).padStart(2, '0')}
                        </span>
                        {t.title}
                      </span>
                      <div className="flex items-center shrink-0">
                        <button
                          type="button"
                          disabled={busy || manageIdx === 0}
                          onClick={() => void handleReorderTrack(t.id, -1)}
                          aria-label={`Move ${t.title} up`}
                          className="p-1.5 text-[#908981] hover:text-[#F4F0E7] cursor-pointer disabled:opacity-30 disabled:cursor-default"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || manageIdx === playlistTracks.length - 1}
                          onClick={() => void handleReorderTrack(t.id, 1)}
                          aria-label={`Move ${t.title} down`}
                          className="p-1.5 text-[#908981] hover:text-[#F4F0E7] cursor-pointer disabled:opacity-30 disabled:cursor-default"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveFromPlaylist(t.id)}
                          aria-label={`Remove ${t.title} from playlist`}
                          className="p-1.5 text-[#908981] hover:text-[#F4F0E7] cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* HISTORY */}
      {tab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <SectionHeader
              as="h3"
              title="Listening history"
              subtitle="Logged with write thresholds: start, throttled progress, completion — never a write per tick."
              meta={`${app.history.length} entries`}
            />
            {app.history.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClearHistory()}
                className="px-4 py-2 border border-[#48423F] text-[#F4F0E7] text-xs font-semibold hover:border-[#F4F0E7] disabled:opacity-50 cursor-pointer"
              >
                Clear history
              </button>
            )}
          </div>
          {app.history.length === 0 ? (
            <EmptyState message="No listening history recorded yet. Select a track while signed in to log an entry." />
          ) : (
            <div className="divide-y divide-[#242221] border-t border-[#2F2A26]">
              {app.history.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-4 py-3.5 px-2">
                  <button
                    type="button"
                    onClick={() => void handlePlayHistory(entry.trackId)}
                    aria-label={`Play again: ${entry.title || entry.trackId}`}
                    className="min-w-0 text-left flex-1 cursor-pointer group"
                  >
                    <p className="text-sm font-semibold text-[#F4F0E7] truncate group-hover:underline">
                      {entry.title || entry.trackId}
                    </p>
                    <p className="text-xs text-[#A29B8F] mt-0.5 truncate">
                      {entry.artistName || 'Unknown'} · {entry.primaryGenre || 'music'} ·{' '}
                      {entry.sourceProvider || 'archive'}
                      {entry.completed ? ' · Completed' : ''}
                      {!entry.completed && entry.progressSec > 0
                        ? ` · ${entry.progressSec}s in`
                        : ''}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteHistoryEntry(user.uid, entry.id);
                      await app.refreshLibrary();
                    }}
                    aria-label="Delete history entry"
                    className="p-2 text-[#908981] hover:text-[#F4F0E7] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBMIT */}
      {tab === 'submit' && (
        <form onSubmit={handleSubmitTrack} className="max-w-xl border border-[#2F2A26] bg-[#141312] p-6 space-y-4">
          <div>
            <h3 className="text-lg font-bold">Submit music for moderation</h3>
            <p className="text-xs text-[#A7A094] mt-1 leading-relaxed">
              Music only. Gaming videos, vlogs, tutorials, news, and podcasts are excluded.
              Submissions enter as pending and unverified — no self-approval is possible.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sub-title" className="block text-xs text-[#A7A094] mb-1">
                Track or edit title
              </label>
              <input
                id="sub-title"
                required
                maxLength={200}
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              />
            </div>
            <div>
              <label htmlFor="sub-artist" className="block text-xs text-[#A7A094] mb-1">
                Artist or creator
              </label>
              <input
                id="sub-artist"
                required
                maxLength={120}
                value={subArtist}
                onChange={(e) => setSubArtist(e.target.value)}
                className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="sub-genre" className="block text-xs text-[#A7A094] mb-1">
                Primary genre
              </label>
              <input
                id="sub-genre"
                required
                value={subGenre}
                onChange={(e) => setSubGenre(e.target.value)}
                className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              />
            </div>
            <div>
              <label htmlFor="sub-lang" className="block text-xs text-[#A7A094] mb-1">
                Language
              </label>
              <input
                id="sub-lang"
                required
                value={subLang}
                onChange={(e) => setSubLang(e.target.value)}
                className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              />
            </div>
            <div>
              <label htmlFor="sub-type" className="block text-xs text-[#A7A094] mb-1">
                Content type
              </label>
              <select
                id="sub-type"
                value={subType}
                onChange={(e) => setSubType(e.target.value as ContentType)}
                className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              >
                {Object.entries(CONTENT_TYPE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="sub-url" className="block text-xs text-[#A7A094] mb-1">
              Original source URL (https://)
            </label>
            <input
              id="sub-url"
              type="url"
              required
              value={subUrl}
              onChange={(e) => setSubUrl(e.target.value)}
              className="w-full px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
              placeholder="https://..."
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Submitting…' : 'Submit for review'}
          </button>
        </form>
      )}
    </section>
  );
}
