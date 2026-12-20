import { useState } from 'react';
import { PlayerProvider, usePlayer } from './player/playerContext';
import { AppProvider, useApp } from './app/appContext';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { MobileNav } from './components/layout/MobileNav';
import { AuthModal } from './components/AuthModal';
import { OnboardingModal } from './components/OnboardingModal';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { GlobalPlayerBar } from './components/GlobalPlayerBar';
import { ExpandedPlayer } from './components/ExpandedPlayer';
import { YouTubeStage } from './components/YouTubeStage';
import { ErrorState } from './components/ui/States';
import { DiscoverView } from './views/DiscoverView';
import { PhonkView } from './views/PhonkView';
import { GenresView } from './views/GenresView';
import { SearchView } from './views/SearchView';
import { DiscoveryView } from './views/DiscoveryView';
import { EditsView } from './views/EditsView';
import { LibraryView } from './views/LibraryView';
import { SettingsView } from './views/SettingsView';
import { AdminView } from './views/AdminView';

function Toast() {
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 z-50 border border-[#F5F5F5] bg-[#0F0F0F] px-4 py-2.5 text-xs text-[#F5F5F5] shadow-xl max-w-xs"
    >
      {toast}
    </div>
  );
}

function Shell() {
  const app = useApp();
  const player = usePlayer();
  const [topQuery, setTopQuery] = useState('');

  const renderView = () => {
    switch (app.view) {
      case 'discover':
        return <DiscoverView />;
      case 'phonk':
        return <PhonkView />;
      case 'discovery':
        return <DiscoveryView />;
      case 'genres':
        return <GenresView />;
      case 'search':
        return <SearchView />;
      case 'edits':
        return <EditsView />;
      case 'library':
        return <LibraryView />;
      case 'settings':
        return <SettingsView />;
      case 'admin':
        return <AdminView />;
      default:
        return <DiscoverView />;
    }
  };

  return (
    <div className="min-h-screen bg-[#090909] text-[#F5F5F5] pb-24 relative">
      {/* Subtle monochrome scanned-paper grain layer */}
      <div className="pointer-events-none fixed inset-0 xerox-grain opacity-40 z-0" aria-hidden="true" />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-[#F5F5F5] focus:text-[#090909] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold"
      >
        Skip to content
      </a>

      <Sidebar view={app.view} onNavigate={app.navigate} isAdmin={app.isAdmin} />

      <div className="lg:pl-52 relative z-10">
        <TopBar
          query={topQuery}
          onQueryChange={setTopQuery}
          onSubmitSearch={() => {
            app.setPendingSearchQuery(topQuery);
            app.navigate('search');
          }}
          onHome={() => app.navigate('discover')}
          authReady={app.authReady}
          user={app.user}
          profile={app.profile}
          onAccountClick={() => (app.user ? app.navigate('settings') : app.openAuth())}
        />
        <MobileNav view={app.view} onNavigate={app.navigate} isAdmin={app.isAdmin} />

        <main
          id="main-content"
          className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 space-y-10"
          tabIndex={-1}
        >
          {app.catalogError && (
            <ErrorState
              message={`Catalogue error: ${app.catalogError} — check the Firebase configuration or try again later.`}
              action={
                <button
                  type="button"
                  onClick={() => void app.reloadCatalog()}
                  className="px-4 py-2 border border-[#F5F5F5] text-[#F5F5F5] text-xs font-semibold hover:bg-[#F5F5F5] hover:text-[#090909] cursor-pointer whitespace-nowrap"
                >
                  Retry
                </button>
              }
            />
          )}

          {renderView()}

          <footer className="border-t border-[#1F1F1F] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#737373]">
            <p>arph0nx · Developed by ar0x</p>
            <p>A universe of music. · Firebase Spark (₹0 budget)</p>
          </footer>
        </main>
      </div>

      <GlobalPlayerBar
        isFavorite={Boolean(player.currentTrack && app.favoriteIds.has(player.currentTrack.id))}
        onToggleFavorite={() => player.currentTrack && void app.toggleFavorite(player.currentTrack)}
      />

      {/* Full-screen expanded listening experience (also the mobile player). */}
      <ExpandedPlayer />

      {/* Single official YouTube player mount — mini stage or expanded hero. */}
      <YouTubeStage />

      <Toast />

      <AuthModal
        open={app.authModalOpen}
        onClose={app.closeAuth}
        onSuccess={() => app.notify('Signed in to arph0nx.')}
      />

      {/* Optional first-run preference picker — never blocks browsing. */}
      <OnboardingModal />

      {app.addToPlaylistTrack && app.user && (
        <AddToPlaylistModal
          track={app.addToPlaylistTrack}
          playlists={app.playlists}
          userId={app.user.uid}
          onClose={() => app.setAddToPlaylistTrack(null)}
          onPlaylistsChanged={app.refreshLibrary}
          onNotice={app.notify}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </PlayerProvider>
  );
}
