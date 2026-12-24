import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  formatAuthError,
  registerWithEmail,
  signInWithEmail,
  signInWithGoogle,
} from '../services/authService';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  useEscapeKey(() => {
    if (open) onClose();
  });
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
      onSuccess();
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
        onSuccess();
        onClose();
      } else {
        await registerWithEmail({ email, password, displayName });
        setNotice(
          'Account created. Check your inbox to verify your email before creating playlists or saving favorites.'
        );
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
        data-app-modal
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md border border-[#37322F] bg-[#141312] p-8">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h2 id="auth-modal-title" className="text-2xl font-bold tracking-tight text-[#F4F0E7]">
              {mode === 'signin' ? 'Sign in to arph0nx' : 'Create account'}
            </h2>
            <p className="text-sm text-[#A7A094] mt-1">
              Public browsing is open without an account. Sign in to save playlists and favorites.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 text-[#A7A094] hover:text-[#F4F0E7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={submitting}
          className="w-full py-2.5 px-4 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] disabled:opacity-50 transition-colors cursor-pointer"
        >
          Continue with Google
        </button>

        <div className="my-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-[#2F2A26]" />
          <span className="text-xs text-[#908981]">or email</span>
          <span className="h-px flex-1 bg-[#2F2A26]" />
        </div>

        <div className="flex gap-1 border border-[#2F2A26] p-1 mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
              setNotice(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'signin' ? 'bg-[#F4F0E7] text-[#0C0B0A]' : 'text-[#A7A094] hover:text-[#F4F0E7]'
            }`}
          >
            Email sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              setNotice(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'register' ? 'bg-[#F4F0E7] text-[#0C0B0A]' : 'text-[#A7A094] hover:text-[#F4F0E7]'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs text-[#B6AFA2] mb-1.5">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                className="w-full px-3.5 py-2.5 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4F0E7]"
                placeholder="Your handle"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs text-[#B6AFA2] mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4F0E7]"
              placeholder="you@domain.com"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs text-[#B6AFA2] mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0C0B0A] border border-[#37322F] text-sm text-[#F4F0E7] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4F0E7]"
              placeholder="Minimum 6 characters"
            />
          </div>

          {error && (
            <p className="text-xs text-[#F4F0E7] border border-[#5B554F] bg-[#201E1D] p-3 leading-relaxed">
              {error}
            </p>
          )}
          {notice && (
            <p className="text-xs text-[#E9E3D8] border border-[#48423F] bg-[#1A1817] p-3 leading-relaxed">
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 border border-[#F4F0E7] text-[#F4F0E7] text-sm font-semibold hover:bg-[#F4F0E7] hover:text-[#0C0B0A] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="text-xs text-[#908981] mt-5 leading-relaxed">
          Google Sign-In is active. Email/Password requires enabling that provider in the Firebase Console.
        </p>
      </div>
    </div>
  );
}
