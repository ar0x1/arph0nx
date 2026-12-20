import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';

interface StateProps {
  message?: string;
  className?: string;
}

export function LoadingState({ message = 'Loading from Firestore…', className = '' }: StateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`border border-[#262626] bg-[#0E0E0E] p-8 flex items-center gap-3 text-sm text-[#A3A3A3] ${className}`}
    >
      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ message, action, className = '' }: StateProps & { action?: ReactNode }) {
  return (
    <div
      className={`border border-[#262626] bg-[#0E0E0E] p-8 sm:p-10 text-center space-y-3 ${className}`}
    >
      <Inbox className="w-5 h-5 mx-auto text-[#737373]" aria-hidden="true" />
      <p className="text-sm text-[#A3A3A3] max-w-md mx-auto leading-relaxed">{message}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, action, className = '' }: StateProps & { action?: ReactNode }) {
  return (
    <div
      role="alert"
      className={`border border-[#525252] bg-[#141414] p-5 flex flex-col sm:flex-row sm:items-center gap-3 ${className}`}
    >
      <AlertTriangle className="w-4 h-4 text-[#F5F5F5] shrink-0" aria-hidden="true" />
      <p className="text-xs sm:text-sm text-[#E5E5E5] leading-relaxed flex-1">{message}</p>
      {action}
    </div>
  );
}
