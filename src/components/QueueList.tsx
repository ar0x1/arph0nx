import { ArrowDown, ArrowUp, Shuffle, Trash2, X, Play } from 'lucide-react';
import { usePlayer } from '../player/playerContext';

interface QueueListProps {
  /** Compact styling for the mini-player flyout. */
  compact?: boolean;
  /** Called after an item is chosen (e.g. close the flyout). */
  onPick?: () => void;
}

/**
 * Shared upcoming-tracks list used by the mini player flyout and the
 * expanded player. Supports play, reorder (up/down), remove, shuffle,
 * and clear — the current track can never be removed (queue consistency).
 */
export function QueueList({ compact = false, onPick }: QueueListProps) {
  const {
    queue,
    queueIndex,
    isPlaying,
    source,
    playQueue,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    shuffleQueueNow,
  } = usePlayer();

  const empty = (
    <p className={`text-xs text-[#A3A3A3] ${compact ? 'px-4 py-5' : 'py-8'}`}>
      The queue is empty. Add tracks with the queue button on any list.
    </p>
  );

  if (queue.length === 0) return empty;

  return (
    <div>
      {!compact && (
        <div className="flex items-center justify-between gap-3 px-1 py-2 border-b border-[#262626]">
          <p className="font-mono text-[10px] uppercase tracking-widest text-[#737373]">
            Up next · {queue.length} track{queue.length === 1 ? '' : 's'}
            {source ? ` · ${source}` : ''}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={shuffleQueueNow}
              className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono uppercase tracking-widest text-[#9E9E9E] hover:text-[#F5F5F5] border border-[#303030] hover:border-[#F5F5F5] transition-colors cursor-pointer"
            >
              <Shuffle className="w-3 h-3" aria-hidden="true" /> Shuffle
            </button>
            <button
              type="button"
              onClick={clearQueue}
              className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono uppercase tracking-widest text-[#9E9E9E] hover:text-[#F5F5F5] border border-[#303030] hover:border-[#F5F5F5] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" /> Clear
            </button>
          </div>
        </div>
      )}

      <ul className={`divide-y divide-[#1A1A1A] ${compact ? '' : 'border-t border-[#262626]'}`}>
        {queue.map((t, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <li
              key={`${t.id}-${idx}`}
              className={`flex items-center gap-2 px-2 ${compact ? 'py-2.5' : 'py-2'} ${
                isCurrent ? 'bg-[#171717]' : 'hover:bg-[#111111]'
              } transition-colors`}
            >
              <button
                type="button"
                onClick={() => {
                  playQueue(queue, idx, source ?? 'Queue');
                  onPick?.();
                }}
                aria-label={`Play ${t.title}`}
                className="w-8 h-8 shrink-0 flex items-center justify-center border border-[#303030] text-[#F5F5F5] hover:bg-[#F5F5F5] hover:text-[#090909] transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
              </button>

              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs font-semibold truncate ${
                    isCurrent ? 'text-[#F5F5F5]' : 'text-[#D4D4D4]'
                  }`}
                >
                  {t.title}
                </p>
                <p className="text-[11px] text-[#9E9E9E] truncate">
                  {t.artistName}
                  {isCurrent && isPlaying ? ' · Now playing' : ''}
                </p>
              </div>

              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => moveQueueItem(idx, idx - 1)}
                  disabled={idx === 0}
                  aria-label={`Move ${t.title} up`}
                  className="p-1.5 text-[#737373] hover:text-[#F5F5F5] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                >
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => moveQueueItem(idx, idx + 1)}
                  disabled={idx === queue.length - 1}
                  aria-label={`Move ${t.title} down`}
                  className="p-1.5 text-[#737373] hover:text-[#F5F5F5] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                >
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => removeFromQueue(idx)}
                  disabled={isCurrent}
                  title={isCurrent ? 'The playing track stays in the queue' : 'Remove from queue'}
                  aria-label={`Remove ${t.title} from queue`}
                  className="p-1.5 text-[#737373] hover:text-[#F5F5F5] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
