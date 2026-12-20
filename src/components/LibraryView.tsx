import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CONTENT_TYPE_LABELS,
  ContentType,
  PlaylistVisibility,
  type Favorite,
  type ListeningHistoryEntry,
  type Playlist,
  type Track,
} from '../types/models';
import { resendVerificationEmail } from '../services/authService';
import { createPlaylist, deletePlaylist } from '../services/playlistService';
import { submitTrackForReview } from '../services/trackService';
import { removeFavorite } from '../services/favoriteService';
import { deleteHistoryEntry } from '../services/historyService';

interface LibraryViewProps {
  user: User | null;
  favorites: Favorite[];
  history: ListeningHistoryEntry[];
  playlists: Playlist[];
  tracks: Track[];
  onRequireAuth: () => void;
  onRefreshLibrary: () => Promise<void>;
  onSelectTrack: (track: Track) => void;
}

export function LibraryView({
  user,
  favorites,
  history,
  playlists,
  tracks,
  onRequireAuth,
  onRefreshLibrary,
  onSelectTrack,
}: LibraryViewProps) {
  const [tab, setTab] = useState<'favorites' | 'playlists' | 'history' | 'submit'>('favorites');
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [playlistDesc, setPlaylistDesc] = useState('');
  const [playlistVisibility, setPlaylistVisibility] = useState<PlaylistVisibility>(
    PlaylistVisibility.PRIVATE
  );
  const [subTitle, setSubTitle] = useState('');
  const [subArtist, setSubArtist] = useState('');
  const [subGenre, setSubGenre] = useState('phonk');
  const [subLang, setSubLang] = useState('English');
  const [subType, setSubType] = useState<ContentType>(ContentType.AUDIO_TRACK);
  const [subUrl, setSubUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!user) {
    return (
      <section className="border border-[#262626] bg-[#0F0F0F] p-10 max-w-xl">
        <h2 className="text-2xl font-bold tracking-tight">Your Library</h2>
        <p className="text-sm text-[#A3A3A3] mt-2 leading-relaxed">
          Sign in to save favorites, build playlists, track listening history, and submit music
          entries to the moderation queue.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-6 px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-sm font-semibold hover:bg-[#DFDFDF] transition-colors cursor-pointer"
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
      await onRefreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create playlist.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await deletePlaylist(playlistId);
      setFeedback('Playlist removed.');
      await onRefreshLibrary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to delete playlist.');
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

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-5">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Library</h2>
          <p className="text-sm text-[#A3A3A3] mt-1">
            {user.displayName || user.email} · <span className="font-mono tabular-nums">{favorites.length}</span> favorites ·{' '}
            <span className="font-mono tabular-nums">{playlists.length}</span> playlists
          </p>
        </div>

        <div className="flex flex-wrap gap-1 border border-[#262626] p-1">
          {([
            ['favorites', 'Favorites'],
            ['playlists', 'Playlists'],
            ['history', 'History'],
            ['submit', 'Submit Music'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setFeedback(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === key ? 'bg-[#F5F5F5] text-[#090909]' : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!user.emailVerified && (
        <div className="border border-[#525252] bg-[#141414] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#E5E5E5]">
            Your email is not yet verified. Firestore Security Rules require verified email accounts for writes.
          </p>
          <button
            type="button"
            onClick={() => resendVerificationEmail(user).then(() => setFeedback('Verification email sent.'))}
            className="px-4 py-1.5 text-xs font-semibold border border-[#F5F5F5] text-[#F5F5F5] hover:bg-[#F5F5F5] hover:text-[#090909] whitespace-nowrap cursor-pointer"
          >
            Resend verification
          </button>
        </div>
      )}

      {feedback && (
        <p className="text-xs text-[#F5F5F5] border border-[#404040] bg-[#141414] px-4 py-3">
          {feedback}
        </p>
      )}

      {tab === 'favorites' && (
        <div className="divide-y divide-[#1F1F1F] border-t border-[#262626]">
          {favorites.length === 0 ? (
            <p className="py-10 text-sm text-[#A3A3A3]">
              No favorites saved yet. Use the heart button on any catalog entry.
            </p>
          ) : (
            favorites.map((fav) => {
              const match = tracks.find((t) => t.id === fav.trackId);
              return (
                <div key={fav.id} className="flex items-center justify-between gap-4 py-3.5 px-2">
                  <button
                    type="button"
                    onClick={() => match && onSelectTrack(match)}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                      {fav.title || fav.trackId}
                    </p>
                    <p className="text-xs text-[#9E9E9E] mt-0.5">
                      {fav.artistName || 'Unknown artist'} · {fav.primaryGenre || 'music'}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await removeFavorite(user.uid, fav.trackId);
                      await onRefreshLibrary();
                    }}
                    aria-label={`Remove ${fav.title || fav.trackId}`}
                    className="p-2 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'playlists' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={handleCreatePlaylist} className="lg:col-span-5 border border-[#262626] bg-[#0F0F0F] p-6 space-y-4 h-fit">
            <h3 className="text-lg font-bold">Create playlist</h3>
            <div>
              <label htmlFor="pl-title" className="block text-xs text-[#A3A3A3] mb-1">
                Title
              </label>
              <input
                id="pl-title"
                required
                maxLength={120}
                value={playlistTitle}
                onChange={(e) => setPlaylistTitle(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                placeholder="Late Night Drift"
              />
            </div>
            <div>
              <label htmlFor="pl-desc" className="block text-xs text-[#A3A3A3] mb-1">
                Description
              </label>
              <textarea
                id="pl-desc"
                rows={2}
                maxLength={500}
                value={playlistDesc}
                onChange={(e) => setPlaylistDesc(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
                placeholder="Optional note"
              />
            </div>
            <div>
              <label htmlFor="pl-vis" className="block text-xs text-[#A3A3A3] mb-1">
                Visibility
              </label>
              <select
                id="pl-vis"
                value={playlistVisibility}
                onChange={(e) => setPlaylistVisibility(e.target.value as PlaylistVisibility)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              >
                <option value={PlaylistVisibility.PRIVATE}>Private</option>
                <option value={PlaylistVisibility.UNLISTED}>Unlisted</option>
                <option value={PlaylistVisibility.PUBLIC}>Public</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-sm font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
            >
              Save playlist
            </button>
          </form>

          <div className="lg:col-span-7 divide-y divide-[#1F1F1F] border-t border-[#262626]">
            {playlists.length === 0 ? (
              <p className="py-10 text-sm text-[#A3A3A3]">No playlists created yet.</p>
            ) : (
              playlists.map((pl) => (
                <div key={pl.playlistId} className="flex items-start justify-between gap-4 py-4 px-2">
                  <div>
                    <p className="text-sm font-semibold text-[#F5F5F5]">{pl.title}</p>
                    <p className="text-xs text-[#9E9E9E] mt-0.5">
                      {pl.visibility} · <span className="font-mono tabular-nums">{pl.trackIds.length}</span> tracks
                    </p>
                    {pl.description && (
                      <p className="text-xs text-[#B3B3B3] mt-1.5 max-w-md">{pl.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePlaylist(pl.playlistId)}
                    aria-label={`Delete playlist ${pl.title}`}
                    className="p-2 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="divide-y divide-[#1F1F1F] border-t border-[#262626]">
          {history.length === 0 ? (
            <p className="py-10 text-sm text-[#A3A3A3]">
              No listening history recorded yet. Select a track while signed in to log an entry.
            </p>
          ) : (
            history.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-4 py-3.5 px-2">
                <div>
                  <p className="text-sm font-semibold text-[#F5F5F5]">{entry.title || entry.trackId}</p>
                  <p className="text-xs text-[#9E9E9E] mt-0.5">
                    {entry.artistName || 'Unknown'} · {entry.primaryGenre || 'music'} · {entry.sourceProvider || 'archive'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteHistoryEntry(user.uid, entry.id);
                    await onRefreshLibrary();
                  }}
                  aria-label="Delete history entry"
                  className="p-2 text-[#8C8C8C] hover:text-[#F5F5F5] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'submit' && (
        <form onSubmit={handleSubmitTrack} className="max-w-xl border border-[#262626] bg-[#0F0F0F] p-6 space-y-4">
          <div>
            <h3 className="text-lg font-bold">Submit music for moderation</h3>
            <p className="text-xs text-[#A3A3A3] mt-1 leading-relaxed">
              Music only. Gaming videos, vlogs, tutorials, news, and podcasts are excluded. Submissions enter as pending and unverified.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sub-title" className="block text-xs text-[#A3A3A3] mb-1">
                Track or edit title
              </label>
              <input
                id="sub-title"
                required
                maxLength={200}
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              />
            </div>
            <div>
              <label htmlFor="sub-artist" className="block text-xs text-[#A3A3A3] mb-1">
                Artist or creator
              </label>
              <input
                id="sub-artist"
                required
                maxLength={120}
                value={subArtist}
                onChange={(e) => setSubArtist(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="sub-genre" className="block text-xs text-[#A3A3A3] mb-1">
                Primary genre
              </label>
              <input
                id="sub-genre"
                required
                value={subGenre}
                onChange={(e) => setSubGenre(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              />
            </div>
            <div>
              <label htmlFor="sub-lang" className="block text-xs text-[#A3A3A3] mb-1">
                Language
              </label>
              <input
                id="sub-lang"
                required
                value={subLang}
                onChange={(e) => setSubLang(e.target.value)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              />
            </div>
            <div>
              <label htmlFor="sub-type" className="block text-xs text-[#A3A3A3] mb-1">
                Content type
              </label>
              <select
                id="sub-type"
                value={subType}
                onChange={(e) => setSubType(e.target.value as ContentType)}
                className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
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
            <label htmlFor="sub-url" className="block text-xs text-[#A3A3A3] mb-1">
              Original source URL (https://)
            </label>
            <input
              id="sub-url"
              type="url"
              required
              value={subUrl}
              onChange={(e) => setSubUrl(e.target.value)}
              className="w-full px-3 py-2 bg-[#090909] border border-[#303030] text-sm text-[#F5F5F5]"
              placeholder="https://..."
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 bg-[#F5F5F5] text-[#090909] text-sm font-semibold hover:bg-[#DFDFDF] disabled:opacity-50 cursor-pointer"
          >
            Submit for review
          </button>
        </form>
      )}
    </section>
  );
}
