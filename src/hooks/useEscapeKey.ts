import { useEffect } from 'react';

/**
 * Close a dialog on Escape (accessibility, Milestone 7).
 * Registers on mount, cleans up on unmount; skips events another handler
 * already claimed (defaultPrevented) so only the topmost surface reacts.
 */
export function useEscapeKey(onClose: () => void): void {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
}
