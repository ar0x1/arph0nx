import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { isEmbedPlayable, usePlayer } from '../player/playerContext';

/**
 * The single mount point for official YouTube playback.
 *
 * Renders exactly one host element and hands it to the player context, which
 * owns the YouTubeController (official IFrame API, nocookie-embed fallback).
 * Positioning switches between a small stage above the mini player and a
 * large hero stage inside the expanded player — the controller is never
 * duplicated, so there is only ever one official player instance.
 */
export function YouTubeStage() {
  const { currentTrack, embedActive, expanded, closeEmbed, attachEmbedHost, status } =
    usePlayer();
  const hostRef = useRef<HTMLDivElement | null>(null);

  const show = Boolean(embedActive && currentTrack && isEmbedPlayable(currentTrack));

  useEffect(() => {
    attachEmbedHost(show ? hostRef.current : null);
    return () => attachEmbedHost(null);
  }, [show, attachEmbedHost]);

  if (!show || !currentTrack) return null;

  const position = expanded
    ? 'fixed top-[68px] left-1/2 -translate-x-1/2 z-50 w-[min(94vw,880px)]'
    : 'fixed bottom-24 right-4 z-40 w-[min(92vw,380px)]';

  return (
    <div
      className={position}
      role="region"
      aria-label="Official YouTube embed player"
    >
      <div className="border border-[#423D39] bg-[#100F0E] shadow-2xl">
        <div ref={hostRef} className="relative aspect-video bg-black" />
        <div className="flex items-center justify-between gap-2 px-2.5 h-8 border-t border-[#2F2A26]">
          <p className="font-mono text-[9px] uppercase tracking-widest text-[#A29B8F] truncate">
            {status === 'loading' ? 'Official player loading…' : 'YouTube · official embed'} ·{' '}
            {currentTrack.title}
          </p>
          <button
            type="button"
            onClick={closeEmbed}
            aria-label="Close official embed"
            className="p-1 text-[#A7A094] hover:text-[#F4F0E7] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
