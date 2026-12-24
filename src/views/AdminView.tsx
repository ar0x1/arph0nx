import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useApp } from '../app/appContext';
import { SectionHeader } from '../components/ui/SectionHeader';
import { AdminOverview } from '../components/admin/AdminOverview';
import { CatalogueManager } from '../components/admin/CatalogueManager';
import { SubmissionsPanel } from '../components/admin/SubmissionsPanel';
import { ModerationQueuePanel } from '../components/admin/ModerationQueuePanel';
import { GenresPanel } from '../components/admin/GenresPanel';
import { ArtistsPanel } from '../components/admin/ArtistsPanel';
import { PlaylistsPanel } from '../components/admin/PlaylistsPanel';
import { ReportsPanel } from '../components/admin/ReportsPanel';
import { ProvidersPanel } from '../components/admin/ProvidersPanel';
import { ActivityLogPanel } from '../components/admin/ActivityLogPanel';
import { SystemPanel } from '../components/admin/SystemPanel';

/**
 * Admin Control Center shell (Milestone 6).
 *
 * Eleven responsive sections behind a single gate. Client visibility is
 * convenience only: EVERY admin read/write is enforced server-side by
 * firestore.rules (isAdmin() = /admins/{uid} allowlist doc or the verified
 * bootstrapped owner email) — never by this component's state.
 */

type AdminSection =
  | 'overview'
  | 'catalogue'
  | 'submissions'
  | 'moderation'
  | 'artists'
  | 'genres'
  | 'playlists'
  | 'reports'
  | 'providers'
  | 'activity'
  | 'system';

const SECTION_LABELS: Array<[AdminSection, string]> = [
  ['overview', 'Overview'],
  ['catalogue', 'Music Catalogue'],
  ['submissions', 'Pending Submissions'],
  ['moderation', 'Content Moderation'],
  ['artists', 'Artists'],
  ['genres', 'Genres'],
  ['playlists', 'Playlists'],
  ['reports', 'User Reports'],
  ['providers', 'Providers'],
  ['activity', 'Activity Logs'],
  ['system', 'System Settings'],
];

export function AdminView() {
  const app = useApp();
  const isAdmin = app.isAdmin;

  const [section, setSection] = useState<AdminSection>('overview');
  const [message, setMessage] = useState<string | null>(null);

  const notify = (msg: string) => setMessage(msg);

  if (!isAdmin) {
    return (
      <section className="border border-[#5B554F] bg-[#1A1817] p-8 sm:p-10 max-w-xl space-y-4">
        <ShieldAlert className="w-6 h-6 text-[#F4F0E7]" aria-hidden="true" />
        <h2 className="text-2xl font-bold tracking-tight">Administrator access required</h2>
        <p className="text-sm text-[#B6AFA2] leading-relaxed">
          This area is protected by Firestore Security Rules server-side. Client-side visibility is
          never used as authorization — sign in with an administrator account to continue.
        </p>
        <button
          type="button"
          onClick={app.openAuth}
          className="px-5 py-2.5 bg-[#F4F0E7] text-[#0C0B0A] text-sm font-semibold hover:bg-[#ECE6DB] cursor-pointer"
        >
          Sign in
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-7">
      <div className="border-b border-[#2F2A26] pb-5 space-y-4">
        <SectionHeader
          title="Admin Console"
          subtitle="Control center — catalogue, moderation, taxonomy, playlists, reports, providers, audit logs. Every action is enforced server-side by Firestore Security Rules."
          meta={app.user?.email ?? ''}
        />
        <nav
          className="flex flex-wrap gap-1"
          role="tablist"
          aria-label="Admin sections"
        >
          {SECTION_LABELS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                section === key
                  ? 'bg-[#F4F0E7] text-[#0C0B0A]'
                  : 'text-[#A7A094] hover:text-[#F4F0E7]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      {message && (
        <p
          className="text-xs text-[#F4F0E7] border border-[#48423F] bg-[#1A1817] px-4 py-3"
          role="status"
        >
          {message}
        </p>
      )}

      {/* Panels remount per section so each loads its own bounded data. */}
      {section === 'overview' && <AdminOverview notify={notify} />}
      {section === 'catalogue' && <CatalogueManager notify={notify} />}
      {section === 'submissions' && <SubmissionsPanel notify={notify} />}
      {section === 'moderation' && <ModerationQueuePanel notify={notify} />}
      {section === 'artists' && <ArtistsPanel notify={notify} />}
      {section === 'genres' && <GenresPanel notify={notify} />}
      {section === 'playlists' && <PlaylistsPanel notify={notify} />}
      {section === 'reports' && <ReportsPanel notify={notify} />}
      {section === 'providers' && <ProvidersPanel notify={notify} />}
      {section === 'activity' && <ActivityLogPanel />}
      {section === 'system' && <SystemPanel notify={notify} />}
    </div>
  );
}
