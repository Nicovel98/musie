import { lazy, Suspense, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sidebar } from './Sidebar';
import { NowPlaying } from './NowPlaying';
import { PlayerBar } from './PlayerBar';
import { MobileTabs } from './MobileTabs';
import { LyricsView } from './LyricsView';
import type { View } from '../types/navigation';
import type { Track } from '../types/track';
import { usePlayerStore } from '../store/usePlayerStore';
import { CoverSearchModal } from './CoverSearchModal';
import { useMediaSession } from '../hooks/useMediaSession';

const Library = lazy(() => import('./Library').then((module) => ({ default: module.Library })));
const EqualizerView = lazy(() =>
  import('./EqualizerView').then((module) => ({ default: module.EqualizerView }))
);
const VisualizerView = lazy(() =>
  import('./VisualizerView').then((module) => ({ default: module.VisualizerView }))
);
const SettingsView = lazy(() =>
  import('./SettingsView').then((module) => ({ default: module.SettingsView }))
);

type LibraryTab = 'library' | 'favorites' | 'playlist';
type LibrarySection = 'tracks' | 'albums' | 'lyrics';
type ThemeMode = 'dark' | 'light';
type DarkTheme = 'quantum' | 'classic';
type LightTheme = 'light' | 'light-quantum';

interface AppShellProps {
  currentView: View;
  setCurrentView: (view: View) => void;
  libraryTab: LibraryTab;
  setLibraryTab: (tab: LibraryTab) => void;
  librarySection: LibrarySection;
  setLibrarySection: (section: LibrarySection) => void;
  selectedLyricsTrack: Track | null;
  setSelectedLyricsTrack: (track: Track | null) => void;
  themeMode: ThemeMode;
  darkTheme: DarkTheme;
  lightTheme: LightTheme;
  themeAffectsAudioUi: boolean;
  setThemeAffectsAudioUi: (value: boolean) => void;
  cycleThemeMode: () => void;
  selectDarkTheme: (theme: DarkTheme) => void;
  selectLightTheme: (theme: LightTheme) => void;
  shouldShowMobileTabs: boolean;
  showSidebar: boolean;
  sidebarPinned: boolean;
  setSidebarPinned: (value: boolean) => void;
  externalAudioError: string | null;
  clearExternalAudioError: () => void;
}

export const AppShell = ({
  currentView,
  setCurrentView,
  libraryTab,
  setLibraryTab,
  librarySection,
  setLibrarySection,
  selectedLyricsTrack,
  setSelectedLyricsTrack,
  themeMode,
  darkTheme,
  lightTheme,
  themeAffectsAudioUi,
  setThemeAffectsAudioUi,
  cycleThemeMode,
  selectDarkTheme,
  selectLightTheme,
  shouldShowMobileTabs,
  showSidebar,
  sidebarPinned,
  setSidebarPinned,
  externalAudioError,
  clearExternalAudioError,
}: AppShellProps) => {
  const [coverSearchTrack, setCoverSearchTrack] = useState<Track | null>(null);
  const updateTrackMetadata = usePlayerStore((state) => state.updateTrackMetadata);
  useMediaSession();
  const navigateView = (view: View) => {
    if (view === 'lyrics') {
      setLibraryTab('library');
      setLibrarySection('lyrics');
      setCurrentView('library');
      return;
    }

    setCurrentView(view);
  };

  return (
    <div className="flex flex-col h-screen w-full bg-[var(--bg-main)] text-[var(--text-main)] overflow-hidden font-sans transition-colors duration-500 relative">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-[var(--bg-main)] px-4 py-3 text-[var(--text-main)] focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent-primary)]"
      >
        Saltar al contenido principal
      </a>
      {externalAudioError && (
        <div
          role="alert"
          className="fixed left-3 right-3 top-3 z-[80] flex items-start gap-3 rounded-2xl border border-red-400/30 bg-[var(--bg-main)] px-4 py-3 text-sm text-[var(--text-main)] shadow-2xl sm:left-1/2 sm:right-auto sm:w-full sm:max-w-xl sm:-translate-x-1/2"
        >
          <p className="flex-1">{externalAudioError}</p>
          <button
            type="button"
            onClick={clearExternalAudioError}
            aria-label="Cerrar mensaje de audio externo"
            className="shrink-0 rounded-full px-2 py-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
          >
            Cerrar
          </button>
        </div>
      )}
      <div className="flex flex-1 overflow-hidden relative">
        {showSidebar && (
          <div className="hidden lg:flex h-full shrink-0 border-r border-[var(--sidebar-border)] h-sm:hidden lg-h-sm:hidden">
            <Sidebar
              setView={navigateView}
              currentView={currentView}
              libraryTab={libraryTab}
              setLibraryTab={setLibraryTab}
              librarySection={librarySection}
              setLibrarySection={setLibrarySection}
              themeMode={themeMode}
              cycleThemeMode={cycleThemeMode}
              isPinned={sidebarPinned}
              setIsPinned={setSidebarPinned}
            />
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 relative overflow-hidden bg-[var(--bg-main)]"
        >
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                Loading view...
              </div>
            }
          >
            <AnimatePresence mode="wait">
              {currentView === 'home' ? (
                <motion.div
                  key="now-playing"
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                  className="absolute inset-0 z-50 bg-[var(--bg-main)] pb-[calc(var(--mobile-tabs-height)+env(safe-area-inset-bottom))] lg:pb-2"
                >
                  <NowPlaying
                    setView={setCurrentView}
                    themeMode={themeMode}
                    cycleThemeMode={cycleThemeMode}
                    useThemeAudioColors={themeAffectsAudioUi}
                    onOpenCoverSearch={setCoverSearchTrack}
                  />
                </motion.div>
              ) : currentView === 'lyrics' ? (
                <motion.div
                  key="lyrics"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ type: 'spring', damping: 24, stiffness: 180 }}
                  className="h-full overflow-y-auto custom-scrollbar pb-[calc(var(--mobile-tabs-height)+var(--mobile-playerbar-height)+env(safe-area-inset-bottom)+1rem)] lg:pb-1"
                >
                  <LyricsView
                    selectedTrack={selectedLyricsTrack}
                    setSelectedTrack={setSelectedLyricsTrack}
                  />
                </motion.div>
              ) : currentView === 'equalizer' ? (
                <motion.div
                  key="equalizer"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ type: 'spring', damping: 24, stiffness: 180 }}
                  className="h-full overflow-y-auto custom-scrollbar pb-[calc(var(--mobile-tabs-height)+var(--mobile-playerbar-height)+env(safe-area-inset-bottom)+1rem)] lg:pb-1"
                >
                  <EqualizerView />
                </motion.div>
              ) : currentView === 'visualizer' ? (
                <motion.div
                  key="visualizer"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ type: 'spring', damping: 24, stiffness: 180 }}
                  className="h-full overflow-y-auto custom-scrollbar pb-[calc(var(--mobile-tabs-height)+var(--mobile-playerbar-height)+env(safe-area-inset-bottom)+1rem)] lg:pb-1"
                >
                  <VisualizerView />
                </motion.div>
              ) : currentView === 'preferences' ? (
                <motion.div
                  key="preferences"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ type: 'spring', damping: 24, stiffness: 180 }}
                  className="h-full overflow-y-auto custom-scrollbar pb-[calc(var(--mobile-tabs-height)+var(--mobile-playerbar-height)+env(safe-area-inset-bottom)+1rem)] lg:pb-1"
                >
                  <SettingsView
                    selectedDarkTheme={darkTheme}
                    selectedLightTheme={lightTheme}
                    setDarkTheme={selectDarkTheme}
                    setLightTheme={selectLightTheme}
                    themeAffectsAudioUi={themeAffectsAudioUi}
                    setThemeAffectsAudioUi={setThemeAffectsAudioUi}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="library"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="h-full overflow-y-auto custom-scrollbar pb-[calc(var(--mobile-tabs-height)+var(--mobile-playerbar-height)+env(safe-area-inset-bottom)+1rem)] lg:pb-1"
                >
                  <Library
                    useThemeAudioColors={themeAffectsAudioUi}
                    activeTab={libraryTab}
                    setActiveTab={setLibraryTab}
                    section={librarySection}
                    setSection={setLibrarySection}
                    onOpenLyrics={() => {
                      setSelectedLyricsTrack(null);
                      setCurrentView('lyrics');
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </Suspense>
        </main>
      </div>

      <div className="relative shrink-0 w-full pb-1">
        <AnimatePresence>
          {currentView !== 'home' && (
            <motion.div
              initial={{ y: 100, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 100, opacity: 0 }}
              className="fixed lg:relative left-0 right-0 bottom-[calc(var(--mobile-tabs-height)+env(safe-area-inset-bottom))] lg:bottom-auto z-40 bg-[var(--playerbar-bg)] border-t border-[var(--playerbar-border)] lg:pb-0"
              style={
                shouldShowMobileTabs
                  ? {
                      position: 'fixed',
                      bottom: 'calc(var(--mobile-tabs-height) + env(safe-area-inset-bottom))',
                    }
                  : undefined
              }
            >
              <div className="w-full px-1">
                <PlayerBar
                  useThemeAudioColors={themeAffectsAudioUi}
                  onOpenCoverSearch={setCoverSearchTrack}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {coverSearchTrack && (
        <CoverSearchModal
          track={coverSearchTrack}
          onClose={() => setCoverSearchTrack(null)}
          updateTrackMetadata={updateTrackMetadata}
        />
      )}

      <div
        className="block lg:hidden h-sm:!block lg-h-sm:!block fixed bottom-0 left-0 right-0 z-50 mobile-tabs-shell"
        style={{ display: shouldShowMobileTabs ? 'block' : 'none' }}
      >
        <MobileTabs currentView={currentView} setView={setCurrentView} />
      </div>
    </div>
  );
};
