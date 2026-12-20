/**
 * YouTube official playback adapter.
 *
 * Compliance (see API_ARCHITECTURE.md §Strict Compliance Rules):
 *  - Uses the official YouTube IFrame Player API when it loads
 *    (https://www.youtube.com/iframe_api) — full transport controls,
 *    timeline, and volume THROUGH the official player.
 *  - If the API cannot load (offline, blocked), falls back to the official
 *    youtube-nocookie embed iframe — still the provider's own player.
 *  - Never extracts audio, never bypasses ads, never downloads media.
 *  - Respects autoplay restrictions: playback is always requested from a
 *    user gesture; if the browser/YouTube blocks it, the UI shows an honest
 *    paused state with a message instead of forcing playback.
 */

export type YouTubePlayerState =
  | 'unstarted'
  | 'ended'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'cued';

export interface YouTubeControllerHandlers {
  onReady: (durationSec: number) => void;
  onStateChange: (state: YouTubePlayerState) => void;
  onError: (code: number) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- YouTube IFrame API has no bundled types here */

const YT_STATE_MAP: Record<number, YouTubePlayerState> = {
  [-1]: 'unstarted',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'cued',
};

let apiPromise: Promise<any | null> | null = null;

/** Load the official IFrame API once; resolves null on failure/timeout. */
export function loadYouTubeApi(timeoutMs = 8000): Promise<any | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const w = window as any;
  if (w.YT && w.YT.Player) return Promise.resolve(w.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve) => {
    const prevReady = w.onYouTubeIframeAPIReady;
    const done = (yt: any | null) => {
      window.clearTimeout(timer);
      resolve(yt);
    };
    const timer = window.setTimeout(() => done(null), timeoutMs);

    w.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      done(w.YT && w.YT.Player ? w.YT : null);
    };

    if (document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      // Script tag already present — wait for the ready callback / timeout.
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => done(null);
    document.head.appendChild(script);
  }).then((yt) => {
    // Cache positive results; allow a retry on a later mount after failure.
    if (yt) apiPromise = Promise.resolve(yt);
    else apiPromise = null;
    return yt;
  });

  return apiPromise;
}

/** Official embed URL (nocookie) used as the no-API fallback. */
export function plainEmbedUrl(videoId: string, autoplay: boolean): string {
  const params = new URLSearchParams({ rel: '0', modestbranding: '1' });
  if (autoplay) params.set('autoplay', '1');
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

/** Honest, human-readable messages for YouTube player error codes. */
export function youtubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube rejected the video id for this entry.';
    case 5:
      return 'The official YouTube player could not play this video in your browser.';
    case 100:
      return 'This YouTube video was not found — it may have been removed.';
    case 101:
    case 150:
      return 'The creator does not allow this video to be embedded here.';
    default:
      return 'YouTube reported a playback error for this video.';
  }
}

/**
 * Controller around a single YT.Player instance mounted into a host element.
 * When the official API is unavailable it degrades to a plain official
 * embed iframe with `controllable === false` (no fake controls).
 */
export class YouTubeController {
  private player: any = null;
  private host: HTMLElement | null = null;
  private videoId: string | null = null;
  private handlers: YouTubeControllerHandlers | null = null;
  private controllable = false;
  private destroyed = false;

  isControllable(): boolean {
    return this.controllable;
  }

  getVideoId(): string | null {
    return this.videoId;
  }

  async mount(
    host: HTMLElement,
    videoId: string,
    handlers: YouTubeControllerHandlers
  ): Promise<void> {
    this.destroy(); // never keep two players alive (single playback instance)
    this.destroyed = false;
    this.host = host;
    this.videoId = videoId;
    this.handlers = handlers;
    host.innerHTML = '';

    const yt = await loadYouTubeApi();
    if (this.destroyed || this.host !== host) return; // superseded while loading

    if (yt && yt.Player) {
      this.controllable = true;
      // YT.Player REPLACES the node it is given — mount into an inner child
      // so our host element (owned by React) survives destroy/mount cycles.
      host.style.position = 'relative';
      const mountPoint = document.createElement('div');
      mountPoint.style.cssText = 'position:absolute;inset:0;';
      host.appendChild(mountPoint);
      this.player = new yt.Player(mountPoint, {
        videoId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e: any) => {
            const duration = Number(e.target.getDuration?.()) || 0;
            handlers.onReady(duration);
            // User-gesture initiated: attempt to start. If YouTube/browser
            // blocks autoplay, state stays paused and the UI says so.
            try {
              e.target.playVideo?.();
            } catch {
              handlers.onStateChange('paused');
            }
          },
          onStateChange: (e: any) => {
            const state = YT_STATE_MAP[Number(e.data)] ?? 'unstarted';
            handlers.onStateChange(state);
          },
          onError: (e: any) => {
            handlers.onError(Number(e.data));
          },
        },
      });
      return;
    }

    // Fallback: official nocookie embed, not controllable from here.
    this.controllable = false;
    const iframe = document.createElement('iframe');
    iframe.src = plainEmbedUrl(videoId, true);
    iframe.title = 'Official YouTube embed player';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;';
    iframe.className = 'yt-fallback-frame';
    host.style.position = 'relative';
    host.appendChild(iframe);
    handlers.onReady(0); // duration unknown without the API
    handlers.onStateChange('playing');
  }

  play(): void {
    if (this.controllable) {
      try {
        this.player?.playVideo?.();
      } catch {
        // Honest no-op: state events will reflect reality.
      }
    }
  }

  pause(): void {
    if (this.controllable) {
      try {
        this.player?.pauseVideo?.();
      } catch {
        // no-op
      }
    }
  }

  seek(seconds: number): void {
    if (this.controllable && Number.isFinite(seconds)) {
      try {
        this.player?.seekTo?.(Math.max(0, seconds), true);
      } catch {
        // no-op
      }
    }
  }

  setVolume(volume01: number): void {
    if (this.controllable) {
      try {
        this.player?.setVolume?.(Math.round(Math.min(1, Math.max(0, volume01)) * 100));
      } catch {
        // no-op
      }
    }
  }

  mute(muted: boolean): void {
    if (this.controllable) {
      try {
        if (muted) this.player?.mute?.();
        else this.player?.unMute?.();
      } catch {
        // no-op
      }
    }
  }

  getCurrentTime(): number {
    if (!this.controllable) return 0;
    try {
      return Number(this.player?.getCurrentTime?.()) || 0;
    } catch {
      return 0;
    }
  }

  getDuration(): number {
    if (!this.controllable) return 0;
    try {
      return Number(this.player?.getDuration?.()) || 0;
    } catch {
      return 0;
    }
  }

  destroy(): void {
    this.destroyed = true;
    try {
      if (this.controllable && this.player?.destroy) this.player.destroy();
    } catch {
      // Player teardown is best-effort.
    }
    this.player = null;
    if (this.host) this.host.innerHTML = '';
    this.controllable = false;
    this.videoId = null;
    this.handlers = null;
    this.host = null;
  }
}
