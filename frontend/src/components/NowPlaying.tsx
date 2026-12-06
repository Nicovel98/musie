import { useEffect, useState } from 'react';
import { Heart, MoreHorizontal, ChevronDown, Moon, Sun, Play, ImagePlus } from 'lucide-react';
import heroThumbnail from '../assets/hero.png';
import { usePlayerStore } from '../store/usePlayerStore';
import { useVisualizer } from '../hooks/useVisualizer';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { VisualizerBars } from './VisualizerBars';
import { VisualizerPresetSelector } from './VisualizerPresetSelector';
import { PlayerBar } from './PlayerBar';
import { VolumeControl } from './VolumeControl';
import { PlaybackControls } from './PlaybackControls';
import { useScrubSeeking } from '../hooks/useScrubSeeking';
import { getProgressPercent } from '../utils/time';
import { useShallow } from 'zustand/react/shallow';
import { LyricsPanel } from './LyricsPanel';
import type { Track } from '../types/track';

interface NowPlayingProps {
  setView: (view: 'home' | 'library' | 'equalizer' | 'preferences') => void;
  themeMode: 'dark' | 'light';
  cycleThemeMode: () => void;
  useThemeAudioColors: boolean;
  onOpenCoverSearch: (track: Track) => void;
}

const getAdaptiveBarCount = (width: number, height: number) => {
  const shortSide = Math.min(width, height);

  if (shortSide < 420) return 16;
  if (shortSide < 520) return 20;
  if (shortSide < 640) return 24;
  if (shortSide < 760) return 28;
  return 32;
};

export const NowPlaying = ({
  setView,
  themeMode,
  cycleThemeMode,
  useThemeAudioColors,
  onOpenCoverSearch,
}: NowPlayingProps) => {
  const isLightMode = themeMode === 'light';
  const isCompactLandscape = useMediaQuery(
    '(orientation: landscape) and (max-height: 640px) and (max-width: 1024px)'
  );
  const isShortHeight = useMediaQuery('(max-height: 500px)');
  const isVeryShort = useMediaQuery('(max-height: 350px)');
  const [barCount, setBarCount] = useState<number>(() => {
    if (typeof window === 'undefined') return 32;

    return getAdaptiveBarCount(window.innerWidth, window.innerHeight);
  });
  const [vizPreset, setVizPreset] = useState<'soft' | 'mid' | 'vivid'>(() => {
    try {
      const stored =
        typeof window !== 'undefined' ? localStorage.getItem('visualizerPreset') : null;
      if (stored === 'soft' || stored === 'mid' || stored === 'vivid') return stored;
    } catch {
      // ignore
    }
    return 'mid';
  });
  const {
    libraryTracks,
    playlistTracks,
    favoriteTrackIds,
    currentTrack,
    lastTrack,
    isPlaying,
    playbackError,
    togglePlay,
    seek,
    duration,
    fastSeek,
    volume,
    setVolume,
    setTrack,
    playPreviousTrack,
    playNextTrack,
    shuffleEnabled,
    repeatMode,
    toggleShuffle,
    cycleRepeatMode,
    toggleTrackFavorite,
    updateTrackMetadata,
  } = usePlayerStore(
    useShallow((state) => ({
      libraryTracks: state.libraryTracks,
      playlistTracks: state.playlistTracks,
      favoriteTrackIds: state.favoriteTrackIds,
      currentTrack: state.currentTrack,
      lastTrack: state.lastTrack,
      isPlaying: state.isPlaying,
      playbackError: state.playbackError,
      togglePlay: state.togglePlay,
      seek: state.seek,
      duration: state.duration,
      fastSeek: state.fastSeek,
      volume: state.volume,
      setVolume: state.setVolume,
      setTrack: state.setTrack,
      playPreviousTrack: state.playPreviousTrack,
      playNextTrack: state.playNextTrack,
      shuffleEnabled: state.shuffleEnabled,
      repeatMode: state.repeatMode,
      toggleShuffle: state.toggleShuffle,
      cycleRepeatMode: state.cycleRepeatMode,
      toggleTrackFavorite: state.toggleTrackFavorite,
      updateTrackMetadata: state.updateTrackMetadata,
    }))
  );

  const goPrev = () => {
    playPreviousTrack();
  };

  const goNext = () => {
    playNextTrack();
  };

  const audioData = useVisualizer(barCount, vizPreset);
  const { handleSeekChange, handleScrubStart, handleScrubEnd } = useScrubSeeking({
    isPlaying,
    togglePlay,
    fastSeek,
  });

  const featuredTrack =
    currentTrack ??
    lastTrack ??
    playlistTracks[playlistTracks.length - 1] ??
    libraryTracks[0] ??
    null;
  const isCurrentTrackFavorite = currentTrack ? favoriteTrackIds.includes(currentTrack.id) : false;

  const progressPercent = getProgressPercent(seek, duration);
  const controlBtnSizeClass = isShortHeight ? 'w-9 h-9' : 'w-11 h-11';
  const controlIconSmall = isShortHeight ? 16 : 18;
  const sectionPadding = isShortHeight ? 'p-0.5' : 'p-1';
  const visualizerWrapperClassName = isCompactLandscape
    ? 'flex min-h-0 flex-1 flex-col gap-2 rounded-[18px] border border-dashed border-[var(--glass-border)] bg-black/5 px-3 py-3'
    : 'flex min-h-0 flex-[0.34] flex-col gap-2 rounded-[18px] border border-dashed border-[var(--glass-border)] bg-black/5 px-3 py-3';
  const visualizerBarsRowClassName = isCompactLandscape
    ? 'relative flex-1 min-h-[clamp(5.5rem,24vh,10rem)] w-full flex items-end justify-center gap-[clamp(2px,0.9vw,4px)]'
    : 'relative flex-1 min-h-[clamp(4rem,10vw,6rem)] w-full flex items-end justify-center gap-[clamp(2px,0.9vw,4px)]';
  const visualizerPlayedBarClassName = useThemeAudioColors
    ? 'bg-[var(--accent-primary)] shadow-[0_0_15px_rgba(0,194,168,0.25)]'
    : 'bg-gradient-to-t from-blue-600 to-purple-500 shadow-[0_0_15px_rgba(37,99,235,0.2)]';
  const visualizerProgressFillClassName = useThemeAudioColors
    ? 'absolute inset-y-0 left-0 bg-[var(--accent-primary)]'
    : 'absolute inset-y-0 left-0 bg-blue-500';
  const visualizerInactiveBarClassName = isLightMode
    ? 'bg-slate-400/75 shadow-[0_0_10px_rgba(15,23,42,0.05)]'
    : 'bg-[var(--text-main)] opacity-35 shadow-[0_0_10px_rgba(255,255,255,0.06)]';
  const controlHoverAccentClass = useThemeAudioColors
    ? 'hover:text-[var(--accent-primary)]'
    : 'hover:text-blue-500';
  const controlHoverSecondaryAccentClass = useThemeAudioColors
    ? 'hover:text-[var(--accent-secondary)]'
    : 'hover:text-blue-400';

  const playOverlayClass = useThemeAudioColors
    ? 'absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--accent-primary)_18%,transparent)] bg-[var(--accent-primary)] text-[var(--bg-main)] shadow-[0_18px_40px_rgba(0,0,0,0.3)] backdrop-blur-sm transition-transform group-hover:scale-105'
    : isLightMode
      ? 'absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300/70 bg-white/90 text-slate-900 shadow-[0_18px_40px_rgba(15,23,42,0.16)] backdrop-blur-sm transition-transform group-hover:scale-105'
      : 'absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/18 bg-white/12 text-[var(--text-main)] shadow-[0_18px_40px_rgba(0,0,0,0.3)] backdrop-blur-sm transition-transform group-hover:scale-105';

  const smallPlayOverlayClass = useThemeAudioColors
    ? 'flex h-12 w-12 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--accent-primary)_18%,transparent)] bg-[var(--accent-primary)] text-[var(--bg-main)] shadow-2xl transition-transform group-hover:scale-105'
    : isLightMode
      ? 'flex h-12 w-12 items-center justify-center rounded-full border border-slate-300/70 bg-white/95 text-slate-900 shadow-2xl transition-transform group-hover:scale-105'
      : 'flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/12 text-[var(--text-main)] shadow-2xl transition-transform group-hover:scale-105';

  useEffect(() => {
    const handleResize = () => {
      setBarCount(getAdaptiveBarCount(window.innerWidth, window.innerHeight));
    };

    handleResize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [isCompactLandscape]);

  if (isVeryShort) {
    // For extremely short screens, replace NowPlaying with the compact PlayerBar
    return (
      <PlayerBar useThemeAudioColors={useThemeAudioColors} onOpenCoverSearch={onOpenCoverSearch} />
    );
  }

  if (currentTrack && isCompactLandscape) {
    return (
      <div className="flex-1 h-full relative overflow-hidden transition-colors duration-500 bg-[var(--bg-main)] px-3 pt-1 pb-[calc(var(--mobile-tabs-height)+env(safe-area-inset-bottom)+0.5rem)] md:px-4">
        <div className="absolute inset-0 -z-10 opacity-18 blur-[120px] scale-150 transition-all duration-1000">
          <img
            src={currentTrack.coverUrl}
            alt=""
            decoding="async"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex relative h-full w-full min-h-0 flex-col rounded-[30px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-2 shadow-[var(--glass-shadow)] backdrop-blur-xl">
          <div className="flex items-center justify-between shrink-0 px-1 py-1">
            <button
              onClick={() => setView('library')}
              aria-label="Volver a la biblioteca"
              className="p-2 -ml-2 text-[var(--text-main)] opacity-40 hover:opacity-100 transition-all active:scale-90"
            >
              <ChevronDown size={28} strokeWidth={2.5} />
            </button>
            <span className="text-[9px] uppercase tracking-[0.5em] text-[var(--text-main)] opacity-70 font-black">
              Now Playing
            </span>
            <span aria-hidden="true" className="text-[var(--text-main)] opacity-40">
              <MoreHorizontal size={22} />
            </span>
            <LyricsPanel
              track={currentTrack}
              seek={seek}
              updateTrackLyrics={(trackId, lyrics) => updateTrackMetadata(trackId, { lyrics })}
              useThemeAudioColors={useThemeAudioColors}
            />
          </div>

          <div className="grid flex-1 min-h-0 grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)] gap-2">
            <section className={`flex min-h-0 flex-col gap-2 ${sectionPadding}`}>
              <div className="relative flex-1 min-h-0 overflow-hidden rounded-[20px] border border-[var(--glass-border)]">
                <img
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
              </div>

              <PlaybackControls
                isPlaying={isPlaying}
                onTogglePlay={togglePlay}
                onPrev={goPrev}
                onNext={goNext}
                shuffleEnabled={shuffleEnabled}
                onToggleShuffle={toggleShuffle}
                repeatMode={repeatMode}
                onCycleRepeat={cycleRepeatMode}
                useThemeAudioColors={useThemeAudioColors}
                buttonSizeClass="h-9 w-9"
                playButtonSizeClass={controlBtnSizeClass}
                iconSize={controlIconSmall}
                playIconSize={isShortHeight ? 18 : 20}
                iconClassName={`text-[var(--text-muted)] transition-colors ${controlHoverAccentClass}`}
                secondaryIconClassName={`text-[var(--text-main)] opacity-70 hover:opacity-100 transition-all active:scale-90 ${controlHoverSecondaryAccentClass}`}
                playButtonClassName={`${controlBtnSizeClass} flex items-center justify-center bg-[var(--text-main)] text-[var(--bg-main)] rounded-full hover:scale-105 transition-all shadow-xl active:scale-95`}
                className="justify-between gap-2 shrink-0 px-1 pt-1"
              />
            </section>

            <section className="flex min-h-0 flex-col gap-3 p-1">
              <div className="flex items-start justify-between gap-4 shrink-0">
                <div className="min-w-0 flex-1 space-y-1 pr-1">
                  <div className="flex items-start gap-2 min-w-0">
                    <h2 className="min-w-0 text-[clamp(1.15rem,3.8vw,1.85rem)] font-black text-[var(--text-main)] tracking-tighter leading-tight break-words">
                      {currentTrack.title}
                    </h2>
                    <button
                      onClick={cycleThemeMode}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[var(--text-muted)] shadow-[var(--glass-shadow)] backdrop-blur-xl hover:text-[var(--text-main)] active:scale-95 transition-all shrink-0"
                      aria-label="Toggle theme"
                    >
                      {isLightMode ? (
                        <Sun className="h-4 w-4 transition-colors" />
                      ) : (
                        <Moon className="h-4 w-4 transition-colors" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenCoverSearch(currentTrack)}
                      aria-label="Buscar o cambiar portada"
                      title="Buscar o cambiar portada"
                      className="flex h-[clamp(2.15rem,6vw,2.5rem)] w-[clamp(2.15rem,6vw,2.5rem)] shrink-0 items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[var(--text-muted)] shadow-[var(--glass-shadow)] backdrop-blur-xl hover:text-[var(--text-main)] active:scale-95 transition-all"
                    >
                      <ImagePlus className="h-[clamp(0.9rem,2.6vw,1.15rem)] w-[clamp(0.9rem,2.6vw,1.15rem)]" />
                    </button>
                  </div>
                  <p className="max-w-full text-[11px] uppercase tracking-[0.28em] text-blue-400 font-bold break-words">
                    {currentTrack.artist}
                  </p>
                </div>

                <LyricsPanel
                  track={currentTrack}
                  seek={seek}
                  updateTrackLyrics={(trackId, lyrics) => updateTrackMetadata(trackId, { lyrics })}
                  useThemeAudioColors={useThemeAudioColors}
                />
                <button
                  onClick={() => toggleTrackFavorite(currentTrack.id)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] shadow-[var(--glass-shadow)] backdrop-blur-xl active:scale-95 transition-all shrink-0 ${
                    isCurrentTrackFavorite
                      ? 'text-red-500'
                      : 'text-[var(--text-muted)] hover:text-red-500'
                  }`}
                  aria-label={
                    isCurrentTrackFavorite
                      ? 'Remove track from favorites'
                      : 'Add track to favorites'
                  }
                  aria-pressed={isCurrentTrackFavorite}
                >
                  <Heart
                    className="h-4 w-4 transition-colors"
                    fill={isCurrentTrackFavorite ? 'currentColor' : 'none'}
                  />
                </button>
              </div>

              {!isShortHeight ? (
                <>
                  <VisualizerPresetSelector
                    className="w-full flex justify-center mb-3"
                    preset={vizPreset}
                    useThemeAudioColors={useThemeAudioColors}
                    onChange={(p) => {
                      setVizPreset(p);
                      try {
                        localStorage.setItem('visualizerPreset', p);
                      } catch {
                        /* ignore */
                      }
                    }}
                  />

                  <VisualizerBars
                    audioData={audioData}
                    seek={seek}
                    duration={duration}
                    progressPercent={progressPercent}
                    minBarHeight={18}
                    onSeekChange={handleSeekChange}
                    onScrubStart={handleScrubStart}
                    onScrubEnd={handleScrubEnd}
                    wrapperClassName={visualizerWrapperClassName}
                    barsRowClassName={visualizerBarsRowClassName}
                    barTransitionClassName="transition-[height,opacity,transform] duration-90 ease-out"
                    playedBarClassName={visualizerPlayedBarClassName}
                    inactiveBarClassName={visualizerInactiveBarClassName}
                    inputClassName="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                    progressRowClassName="flex items-center justify-between gap-2 mt-0.5 font-mono text-[10px] text-[var(--text-muted)] tabular-nums"
                    progressTrackClassName="h-px flex-1 bg-[var(--glass-border)] mx-2 relative overflow-hidden rounded-full"
                    progressFillClassName={visualizerProgressFillClassName}
                    timeClassName="shrink-0"
                  />
                </>
              ) : null}

              <div className="shrink-0 space-y-2">
                <VolumeControl
                  volume={volume}
                  onVolumeChange={setVolume}
                  size={isShortHeight ? 'sm' : 'md'}
                  showLabel={!isShortHeight}
                  useThemeAudioColors={useThemeAudioColors}
                />
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  if (!currentTrack) {
    if (isCompactLandscape) {
      return (
        <div className="flex-1 h-full relative overflow-hidden transition-colors duration-500 bg-[var(--bg-main)] px-3 pt-1 pb-[calc(var(--mobile-tabs-height)+env(safe-area-inset-bottom)+0.5rem)] md:px-4">
          <div className="absolute inset-0 -z-10 opacity-18 blur-[120px] scale-150 transition-all duration-1000">
            <img
              src={featuredTrack?.coverUrl || heroThumbnail}
              alt=""
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex relative h-full w-full min-h-0 flex-col rounded-[30px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-2 shadow-[var(--glass-shadow)] backdrop-blur-xl">
            <div className="flex items-center justify-between shrink-0 px-1 py-1">
              <button
                onClick={() => setView('library')}
                aria-label="Volver a la biblioteca"
                className="p-2 -ml-2 text-[var(--text-main)] opacity-40 hover:opacity-100 transition-all active:scale-90"
              >
                <ChevronDown size={28} strokeWidth={2.5} />
              </button>
              <span className="text-[9px] uppercase tracking-[0.5em] text-[var(--text-main)] opacity-70 font-black">
                Now Playing
              </span>
              <span aria-hidden="true" className="text-[var(--text-main)] opacity-40">
                <MoreHorizontal size={22} />
              </span>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)] gap-2">
              <section className="flex min-h-0 flex-col gap-2 p-1">
                <button
                  onClick={() => featuredTrack && setTrack(featuredTrack)}
                  className="group relative flex-1 min-h-0 overflow-hidden rounded-[24px] border border-[var(--glass-border)] bg-[var(--bg-elevated)] shadow-[0_30px_70px_rgba(0,0,0,0.32)] transition-transform duration-500 hover:scale-[1.01] active:scale-[0.98]"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-500/15 via-transparent to-purple-500/15 mix-blend-screen" />
                  <div className="absolute inset-0 ring-1 ring-white/5 rounded-[24px]" />
                  <img
                    src={featuredTrack?.coverUrl || heroThumbnail}
                    alt={featuredTrack ? featuredTrack.title : 'Musie'}
                    className="h-full w-full object-cover scale-[1.03] transition-transform duration-700 group-hover:scale-[1.08]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                  <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.24em] text-white/85 backdrop-blur-md">
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-400 shadow-[0_0_10px_rgba(96,165,250,0.9)]" />
                    Preview
                  </div>
                  {featuredTrack ? (
                    <div className={playOverlayClass}>
                      <Play size={18} fill="currentColor" className="ml-0.5" />
                    </div>
                  ) : null}
                </button>
              </section>

              <section className="flex min-h-0 flex-col justify-center gap-4 p-1 text-center">
                <div className="min-w-0 space-y-2 px-1">
                  <p className="text-[10px] uppercase tracking-[0.42em] text-[var(--text-main)] opacity-35 font-black">
                    {featuredTrack ? 'Featured thumbnail' : 'Home'}
                  </p>
                  <h2 className="min-w-0 text-[clamp(1.05rem,3.2vw,1.6rem)] font-black text-[var(--text-main)] tracking-tighter leading-tight break-words">
                    {featuredTrack ? featuredTrack.title : 'Tu reproductor está listo'}
                  </h2>
                  <p className="mx-auto max-w-[16rem] text-[11px] uppercase tracking-[0.22em] text-blue-400 font-bold break-words">
                    {featuredTrack ? featuredTrack.artist : 'Entra a Library para cargar música'}
                  </p>
                </div>

                <div className="space-y-3">
                  <p className="mx-auto max-w-[18rem] text-[clamp(0.95rem,2.1vw,1.08rem)] font-semibold text-[var(--text-main)] leading-relaxed tracking-tight">
                    {featuredTrack
                      ? 'Toca el thumbnail para iniciar la reproducción y entrar al modo Now Playing.'
                      : 'Sube o selecciona una canción desde Library para que aparezca aquí el thumbnail inicial.'}
                  </p>

                  <div className="flex items-center justify-center gap-3">
                    <button
                      onClick={() => setView('library')}
                      className="px-4 py-3 rounded-full bg-[var(--text-main)] text-[var(--bg-main)] font-black text-[11px] uppercase tracking-[0.18em] hover:scale-105 transition-transform"
                    >
                      Ir a Library
                    </button>
                    {featuredTrack ? (
                      <button
                        onClick={() => setTrack(featuredTrack)}
                        className="px-4 py-3 rounded-full border border-[var(--glass-border)] text-[var(--text-main)] font-black text-[11px] uppercase tracking-[0.18em] hover:bg-[var(--glass-bg)] transition-colors"
                      >
                        Play
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 h-full flex flex-col items-center justify-between p-4 md:p-10 pb-10 md:pb-8 relative overflow-hidden transition-colors duration-500 bg-[var(--bg-main)]">
        <div className="absolute inset-0 -z-10 opacity-20 blur-[140px] scale-150 transition-all duration-1000">
          <img
            src={featuredTrack?.coverUrl || heroThumbnail}
            alt=""
            className="w-full h-full object-cover"
          />
        </div>

        <div className="w-full max-w-4xl flex flex-col items-center justify-between gap-3 h-full">
          <div className="w-full flex justify-between items-center shrink-0 px-2 py-2">
            <button
              onClick={() => setView('library')}
              aria-label="Volver a la biblioteca"
              className="p-2 -ml-2 text-[var(--text-main)] opacity-40 hover:opacity-100 transition-all active:scale-90"
            >
              <ChevronDown size={32} strokeWidth={2.5} />
            </button>
            <span className="text-[10px] uppercase tracking-[0.5em] text-[var(--text-main)] opacity-70 font-black">
              Now Playing
            </span>
            <span aria-hidden="true" className="text-[var(--text-main)] opacity-40">
              <MoreHorizontal size={24} />
            </span>
          </div>

          <div className="flex-1 w-full flex flex-col items-center justify-center gap-4 min-h-0">
            <button
              onClick={() => featuredTrack && setTrack(featuredTrack)}
              className="group relative w-full max-w-[320px] aspect-square rounded-[42px] overflow-hidden border border-[var(--glass-border)] bg-[var(--bg-elevated)] shadow-[0_45px_90px_rgba(0,0,0,0.38)] transition-transform duration-500 hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.16),transparent_38%),linear-gradient(135deg,rgba(59,130,246,0.16),transparent_45%,rgba(168,85,247,0.14))]" />
              <div className="absolute inset-0 ring-1 ring-white/8 rounded-[42px]" />
              <img
                src={featuredTrack?.coverUrl || heroThumbnail}
                alt={featuredTrack ? featuredTrack.title : 'Musie'}
                className="h-full w-full object-cover scale-[1.025] transition-transform duration-700 group-hover:scale-[1.07]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/78 via-black/22 to-transparent" />
              <div className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-[10px] font-black uppercase tracking-[0.24em] text-white/85 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-400 shadow-[0_0_10px_rgba(96,165,250,0.9)]" />
                Preview
              </div>
              <div className="absolute inset-x-4 bottom-4 flex flex-col items-center gap-3 text-center">
                <div className="min-w-0 max-w-[88%]">
                  <p className="text-[10px] uppercase tracking-[0.42em] text-white/55 font-black">
                    {featuredTrack ? 'Featured thumbnail' : 'Home'}
                  </p>
                  <h2 className="mt-2 text-[clamp(1.6rem,4vw,2.15rem)] font-black text-white tracking-tighter leading-[0.95] line-clamp-2">
                    {featuredTrack ? featuredTrack.title : 'Tu reproductor está listo'}
                  </h2>
                  <p className="mt-2 text-[11px] sm:text-[12px] text-white/72 font-semibold uppercase tracking-[0.24em] truncate">
                    {featuredTrack ? featuredTrack.artist : 'Entra a Library para cargar música'}
                  </p>
                </div>
                <p className="mx-auto max-w-[22rem] text-[clamp(0.95rem,1.7vw,1.02rem)] font-semibold text-white/88 leading-relaxed tracking-tight">
                  {featuredTrack
                    ? 'Toca el thumbnail para empezar a reproducir y entrar al modo Now Playing.'
                    : 'Carga una canción desde Library y convierte este thumbnail en tu acceso directo al reproductor.'}
                </p>
                {featuredTrack ? (
                  <div className={smallPlayOverlayClass}>
                    <Play size={20} fill="currentColor" className="ml-0.5" />
                  </div>
                ) : null}
              </div>
            </button>

            <div className="max-w-md text-center space-y-3 px-6">
              <h3 className="text-[clamp(1.35rem,4vw,2rem)] font-black tracking-tighter text-[var(--text-main)]">
                Home
              </h3>
              <p className="mx-auto max-w-2xl text-[clamp(1rem,2.35vw,1.15rem)] font-semibold text-[var(--text-main)] leading-relaxed tracking-tight">
                {featuredTrack
                  ? 'Toca el thumbnail para iniciar la reproducción y entrar al modo Now Playing.'
                  : 'Sube o selecciona una canción desde Library para que aparezca aquí el thumbnail inicial.'}
              </p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  onClick={() => setView('library')}
                  className="px-5 py-3 rounded-full bg-[var(--text-main)] text-[var(--bg-main)] font-black text-sm uppercase tracking-[0.2em] hover:scale-105 transition-transform"
                >
                  Ir a Library
                </button>
                {featuredTrack ? (
                  <button
                    onClick={() => setTrack(featuredTrack)}
                    className="px-5 py-3 rounded-full border border-[var(--glass-border)] text-[var(--text-main)] font-black text-sm uppercase tracking-[0.2em] hover:bg-[var(--glass-bg)] transition-colors"
                  >
                    Play
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 h-full flex flex-col items-center justify-between px-4 pt-2 pb-8 md:px-10 md:pt-4 md:pb-6 relative overflow-hidden transition-colors duration-500 bg-[var(--bg-main)]">
      {/* 1. FONDO DINÁMICO (Blur Profundo) */}
      <div className="absolute inset-0 -z-10 opacity-20 blur-[140px] scale-150 transition-all duration-1000">
        <img
          src={currentTrack.coverUrl}
          alt=""
          decoding="async"
          className="w-full h-full object-cover"
        />
      </div>

      <div className="max-w-4xl xl:max-w-6xl w-full h-full flex flex-col justify-between items-center gap-2 md:gap-3 pb-8 md:pb-8">
        {/* 2. CABECERA (Transparente) */}
        <div className="w-full flex justify-between items-center shrink-0 px-2 py-2">
          <button
            onClick={() => setView('library')}
            aria-label="Volver a la biblioteca"
            className="p-2 -ml-2 text-[var(--text-main)] opacity-40 hover:opacity-100 transition-all active:scale-90"
          >
            <ChevronDown size={32} strokeWidth={2.5} />
          </button>
          <span className="text-[10px] uppercase tracking-[0.5em] text-[var(--text-main)] opacity-70 font-black">
            Now Playing
          </span>
          <span aria-hidden="true" className="text-[var(--text-main)] opacity-40">
            <MoreHorizontal size={24} />
          </span>
        </div>

        {/* 3. PORTADA GIGANTE (Efecto Glass - Responsivo) */}
        <div className="relative group flex-[1.62] flex items-center justify-center min-h-0 w-full px-[clamp(1rem,5vw,2rem)] my-[clamp(0.06rem,0.3vw,0.18rem)]">
          <div className="absolute inset-0 bg-blue-600/5 rounded-full blur-[100px]" />
          <img
            src={currentTrack.coverUrl}
            alt={currentTrack.title}
            decoding="async"
            className="h-full max-h-[82vh] md:max-h-[90vh] aspect-square object-cover rounded-[clamp(24px,8vw,48px)] shadow-[0_40px_80px_rgba(0,0,0,0.4)] border border-[var(--glass-border)] transition-transform duration-700 hover:scale-[1.02]"
          />
        </div>

        {/* 4. INFO PISTA CENTRADA (Tipografía Fluida) */}
        <div className="w-full flex items-center justify-center px-[clamp(0.75rem,3vw,1.5rem)] shrink-0 relative py-[clamp(0.15rem,0.45vw,0.3rem)] gap-2">
          <button
            className="flex h-[clamp(2.15rem,6vw,2.5rem)] w-[clamp(2.15rem,6vw,2.5rem)] items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[var(--text-muted)] shadow-[var(--glass-shadow)] backdrop-blur-xl hover:text-[var(--text-main)] active:scale-95 transition-all shrink-0"
            onClick={cycleThemeMode}
            aria-label="Toggle theme"
          >
            {isLightMode ? (
              <Sun className="h-[clamp(0.9rem,2.6vw,1.15rem)] w-[clamp(0.9rem,2.6vw,1.15rem)] transition-colors" />
            ) : (
              <Moon className="h-[clamp(0.9rem,2.6vw,1.15rem)] w-[clamp(0.9rem,2.6vw,1.15rem)] transition-colors" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onOpenCoverSearch(currentTrack)}
            aria-label="Buscar o cambiar portada"
            title="Buscar o cambiar portada"
            className="flex h-[clamp(2.15rem,6vw,2.5rem)] w-[clamp(2.15rem,6vw,2.5rem)] shrink-0 items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[var(--text-muted)] shadow-[var(--glass-shadow)] backdrop-blur-xl hover:text-[var(--text-main)] active:scale-95 transition-all"
          >
            <ImagePlus className="h-[clamp(0.9rem,2.6vw,1.15rem)] w-[clamp(0.9rem,2.6vw,1.15rem)]" />
          </button>
          <div className="flex flex-col items-center text-center flex-1 min-w-0">
            <h2 className="text-[clamp(1rem,4.25vw,1.6rem)] font-black text-[var(--text-main)] tracking-tighter leading-tight truncate w-full">
              {currentTrack.title}
            </h2>
            <p className="text-[clamp(0.6rem,1.45vw,0.8rem)] text-blue-500 font-bold tracking-[0.18em] uppercase mt-[clamp(0.08rem,0.16vw,0.2rem)] opacity-80 line-clamp-1">
              {currentTrack.artist}
            </p>
            {playbackError && (
              <p
                role="alert"
                className="mt-1 max-w-full truncate text-[10px] font-semibold text-red-400"
              >
                {playbackError}
              </p>
            )}
          </div>
          <LyricsPanel
            track={currentTrack}
            seek={seek}
            updateTrackLyrics={(trackId, lyrics) => updateTrackMetadata(trackId, { lyrics })}
            useThemeAudioColors={useThemeAudioColors}
          />
          <button
            onClick={() => toggleTrackFavorite(currentTrack.id)}
            className={`flex h-[clamp(2.15rem,6vw,2.5rem)] w-[clamp(2.15rem,6vw,2.5rem)] items-center justify-center rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] shadow-[var(--glass-shadow)] backdrop-blur-xl active:scale-95 transition-all shrink-0 ${
              isCurrentTrackFavorite
                ? 'text-red-500'
                : 'text-[var(--text-muted)] hover:text-red-500'
            }`}
            aria-label={
              isCurrentTrackFavorite ? 'Remove track from favorites' : 'Add track to favorites'
            }
            aria-pressed={isCurrentTrackFavorite}
          >
            <Heart
              className="h-[clamp(0.9rem,2.6vw,1.15rem)] w-[clamp(0.9rem,2.6vw,1.15rem)] transition-colors"
              fill={isCurrentTrackFavorite ? 'currentColor' : 'none'}
            />
          </button>
        </div>

        {/* 5. VISUALIZER CON GRADIENTE VERTICAL */}
        {!isShortHeight ? (
          <>
            <VisualizerPresetSelector
              preset={vizPreset}
              useThemeAudioColors={useThemeAudioColors}
              onChange={(p) => {
                setVizPreset(p);
                try {
                  localStorage.setItem('visualizerPreset', p);
                } catch {
                  /* ignore */
                }
              }}
            />

            <VisualizerBars
              audioData={audioData}
              seek={seek}
              duration={duration}
              progressPercent={progressPercent}
              minBarHeight={18}
              onSeekChange={handleSeekChange}
              onScrubStart={handleScrubStart}
              onScrubEnd={handleScrubEnd}
              wrapperClassName="flex w-full flex-[1.1] min-h-[clamp(5rem,12vh,9rem)] flex-col px-[clamp(1rem,5vw,2rem)]"
              barsRowClassName="relative flex-1 min-h-[clamp(4rem,10vw,6rem)] flex items-end justify-center gap-[clamp(2px,0.9vw,4px)]"
              barTransitionClassName="transition-[height,opacity,transform] duration-90 ease-out"
              playedBarClassName={visualizerPlayedBarClassName}
              inactiveBarClassName={visualizerInactiveBarClassName}
              inputClassName="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
              progressRowClassName="flex items-center justify-between gap-2 mt-0.5 font-mono text-[10px] text-[var(--text-muted)] tabular-nums"
              progressTrackClassName="h-px flex-1 bg-[var(--glass-border)] mx-2 relative overflow-hidden rounded-full"
              progressFillClassName={visualizerProgressFillClassName}
              timeClassName="shrink-0"
            />
          </>
        ) : null}

        {/* 6. CONTROLES Y VOLUMEN SOBREAMPLIFICADO (Glass Style - Responsivo) */}
        <div className="w-full md:max-w-sm lg:max-w-md flex flex-col gap-[clamp(0.6rem,1.6vw,0.9rem)] pb-[clamp(0.6rem,1.2vw,0.9rem)] shrink-0 mt-[clamp(0.2rem,0.8vw,0.4rem)] px-[clamp(0.5rem,3vw,1rem)]">
          <div className="flex items-center justify-center">
            <PlaybackControls
              isPlaying={isPlaying}
              onTogglePlay={togglePlay}
              onPrev={goPrev}
              onNext={goNext}
              shuffleEnabled={shuffleEnabled}
              onToggleShuffle={toggleShuffle}
              repeatMode={repeatMode}
              onCycleRepeat={cycleRepeatMode}
              useThemeAudioColors={useThemeAudioColors}
              buttonSizeClass="h-[clamp(1.25rem,4vw,1.5rem)] w-[clamp(1.25rem,4vw,1.5rem)]"
              playButtonSizeClass="h-[clamp(3rem,10vw,4rem)] w-[clamp(3rem,10vw,4rem)]"
              iconSize={isShortHeight ? 16 : 18}
              playIconSize={isShortHeight ? 20 : 28}
              className="justify-center gap-[clamp(1rem,4vw,2rem)]"
            />
          </div>

          {/* VOLUMEN TÁCTIL (0-200%) CON BOTÓN DE RESET 100% */}
          <div className="w-full">
            <VolumeControl
              volume={volume}
              onVolumeChange={setVolume}
              size={isShortHeight ? 'sm' : 'md'}
              showLabel={!isShortHeight}
              useThemeAudioColors={useThemeAudioColors}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
