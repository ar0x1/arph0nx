import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Playlist, Track } from '../types/models';
import { PlaylistVisibility } from '../types/models';
import { addTrackToPlaylist, createPlaylist } from '../services/playlistService';

interface AddToPlaylistModalProps {
  track: Track;
  playlists: Playlist[];
  userId: string;
  onClose: () => void;
  onPlaylistsChanged: () => Promise<void>;
  onNotice: (message: string) => void;
}

/** Modal to save a track into an existing playlist or create a new one. */
export function AddToPlaylistModal({
  track,
  playlists,
  userId,
  onClose,
  onPlaylistsChanged,
  onNotice,
}: AddToPlaylistModalProps) {
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleAdd = async (playlistId: string, title: string) => {
    setBusy(true);
    setError(null);
    try {
      await addTrackToPlaylist(playlistId, track.id);
      onNotice(`Added "${track.title}" to ${title}.`);
      await onPlaylistsChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add track to playlist.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createPlaylist(userId, {
        title: newTitle.trim(),
        visibility: PlaylistVisibility.PRIVATE,
        trackIds: [track.id],
      });
      onNotice(`Created playlist "${created.title}" with this track.`);
      await onPlaylistsChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create playlist.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
        data-app-modal
      aria-modal="true"
      aria-labelledby="add-to-playlist-title"
    >
      <div className="w-full max-w-md border border-[#37322F] bg-[#141312] p-6 max-h-[80vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-1">
          <div className="min-w-0">
            <h2 id="add-to-playlist-title" className="text-lg font-bold text-[#F4F0E7] truncate">
              Save to playlist
            </h2>
            <p className="text-xs text-[#A29B8F] mt-1 truncate">
              {track.title} · {track.artistName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 text-[#A7A094] hover:text-[#F4F0E7] cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <p className="mt-3 text-xs text-[#F4F0E7] border border-[#5B554F] bg-[#201E1D] p-3">
            {error}
          </p>
        )}

        <ul className="mt-4 divide-y divide-[#242221] border-t border-[#2F2A26]">
          {playlists.length === 0 && (
            <li className="py-4 text-xs text-[#A7A094]">No playlists yet — create one below.</li>
          )}
          {playlists.map((pl) => (
            <li key={pl.playlistId} className="py-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAdd(pl.playlistId, pl.title)}
                className="w-full text-left px-1 py-1.5 hover:bg-[#1A1817] transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="text-sm font-semibold text-[#F4F0E7] block truncate">{pl.title}</span>
                <span className="font-mono text-[10px] text-[#7A746C] uppercase">
                  {pl.visibility} · {pl.trackIds.length}/100 tracks
                </span>
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={handleCreate} className="mt-5 border-t border-[#2F2A26] pt-4 space-y-3">
          <label htmlFor="addpl-title" className="block text-xs text-[#A7A094]">
            New playlist title
          </label>
          <div className="flex gap-2">
            <input
              id="addpl-title"
              required
              maxLength={120}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Late Night Drift"
              className="flex-1 min-w-0 px-3 py-2 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7]"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 bg-[#F4F0E7] text-[#0C0B0A] text-xs font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
