import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('arph0nx ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let readable = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error && parsed.operationType) {
          readable = `${parsed.operationType.toUpperCase()} denied on ${parsed.path || 'Firestore'}: ${parsed.error}`;
        }
      } catch {
        // Keep plain message
      }

      return (
        <div className="min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center p-6">
          <div className="max-w-lg w-full border border-[#2E2E2E] bg-[#111111] p-8 space-y-4">
            <h1 className="text-2xl font-bold tracking-tight">Something interrupted arph0nx</h1>
            <p className="text-sm text-[#BDBDBD] leading-relaxed font-mono break-words">{readable}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-semibold bg-[#F5F5F5] text-[#090909] hover:bg-[#DCDCDC] transition-colors whitespace-nowrap"
            >
              Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
