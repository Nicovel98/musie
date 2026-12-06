import { Howl, Howler } from 'howler';
import type { Track } from '../types/track';
import { reportClientError } from '../services/errorReporter';
import { libraryDatabase } from './libraryDatabase';
import { applyEqBandsToFilters, buildEqFilters } from './eq';
import type { PlayerState } from './usePlayerStore';
import type { RepeatMode } from './playerPersistence';

interface HowlInternal extends Howl {
  _sounds: { _node: HTMLAudioElement }[];
}

interface AudioDebugWindow extends Window {
  __musie_debug?: {
    analyzer?: AnalyserNode;
    mediaNode?: HTMLAudioElement;
    source?: MediaElementAudioSourceNode;
  };
}

type PlayerStoreSet = (
  partial: Partial<PlayerState> | ((state: PlayerState) => Partial<PlayerState>)
) => void;

const debugAudio = (...args: unknown[]) => {
  if (import.meta.env.DEV) console.debug(...args);
};

const disconnectAudioNode = (node: AudioNode | null) => {
  try {
    node?.disconnect();
  } catch {
    // Audio nodes may already be disconnected by the browser.
  }
};

export const cleanupAudioResources = (
  resources: Pick<
    PlayerState,
    | 'howl'
    | 'audioCleanup'
    | 'mediaSource'
    | 'gainNode'
    | 'compressor'
    | 'analyzer'
    | 'eqInput'
    | 'eqOutput'
    | 'eqFilters'
    | 'objectUrl'
    | 'audioWatchdogId'
  >
) => {
  resources.howl?.stop();
  resources.howl?.unload();
  resources.audioCleanup?.();
  disconnectAudioNode(resources.mediaSource);
  disconnectAudioNode(resources.gainNode);
  disconnectAudioNode(resources.compressor);
  disconnectAudioNode(resources.analyzer);
  disconnectAudioNode(resources.eqInput);
  disconnectAudioNode(resources.eqOutput);
  resources.eqFilters.forEach(disconnectAudioNode);
  if (resources.objectUrl) URL.revokeObjectURL(resources.objectUrl);
  if (resources.audioWatchdogId) clearInterval(resources.audioWatchdogId);
};

const mediaSourceNodes = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

const getTrackSource = (track: Track) => {
  if (track.fileData) {
    const file = track.fileData;
    const filename = 'name' in file && typeof file.name === 'string' ? file.name : '';
    const filenameFormat = filename.split('.').pop()?.toLowerCase();
    const mimeFormat = file.type.split('/')[1]?.split(';')[0].toLowerCase();
    const normalizedMimeFormat =
      mimeFormat === 'mpeg'
        ? 'mp3'
        : mimeFormat === 'mp4' || mimeFormat === 'x-m4a'
          ? 'm4a'
          : mimeFormat === 'x-wav' || mimeFormat === 'wave'
            ? 'wav'
            : mimeFormat;
    const format = filenameFormat || normalizedMimeFormat || undefined;

    return {
      src: URL.createObjectURL(file),
      format,
      isObjectUrl: true,
    };
  }

  const remoteUrl = track.audioUrl?.trim();
  if (!remoteUrl) return null;

  const extension = remoteUrl.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase();
  return {
    src: remoteUrl,
    format: extension || undefined,
    isObjectUrl: false,
  };
};

const clampSeekValue = (val: number, duration: number) => {
  if (!Number.isFinite(val)) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return Math.max(0, val);
  return Math.min(Math.max(0, val), duration);
};

const getTrackIndex = (tracks: Track[], currentTrack: Track | null) =>
  currentTrack ? tracks.findIndex((track) => track.id === currentTrack.id) : -1;

const getLibraryTrackIds = (state: PlayerState) =>
  state.libraryTrackIds.length > 0 || state.libraryTracks.length === 0
    ? state.libraryTrackIds
    : state.libraryTracks.map((track) => track.id);

const usesIndexedLibrary = (state: PlayerState) =>
  libraryDatabase.isSupported() || state.libraryTrackIds.length > state.libraryTracks.length;

const resolveLibraryTrackById = async (
  trackId: string,
  get: () => PlayerState,
  set: PlayerStoreSet
): Promise<Track | null> => {
  if (libraryDatabase.isSupported()) {
    try {
      const track = await libraryDatabase.getTrack(trackId);
      if (track) return track;
    } catch (error) {
      reportClientError('persistence', 'playback-load', error);
    }
  }

  const cachedTrack = get().libraryTracks.find((track) => track.id === trackId);
  if (cachedTrack) return cachedTrack;

  reportClientError(
    'persistence',
    'playback-load',
    new Error(`Library track ${trackId} is missing from the catalog.`)
  );
  set({ playbackError: 'No se pudo acceder a esta canción de la biblioteca.' });
  return null;
};

const getNextLibraryTrackId = (
  trackIds: string[],
  currentIndex: number,
  shuffleEnabled: boolean,
  repeatMode: RepeatMode,
  shuffleHistoryIds: string[]
) => {
  if (shuffleEnabled && trackIds.length > 1) {
    const history = new Set(shuffleHistoryIds);
    let candidates = trackIds.filter(
      (trackId, index) => index !== currentIndex && !history.has(trackId)
    );
    if (candidates.length === 0) {
      candidates = trackIds.filter((_, index) => index !== currentIndex);
    }
    return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
  }

  const nextIndex = currentIndex + 1;
  if (nextIndex < trackIds.length) return trackIds[nextIndex];
  return repeatMode === 'all' ? (trackIds[0] ?? null) : null;
};

const getTrackListByPlaybackContext = (
  state: Pick<PlayerState, 'libraryTracks' | 'playlistTracks' | 'playbackContext'>
) => {
  if (state.playbackContext === 'playlist' && state.playlistTracks.length > 0) {
    return state.playlistTracks;
  }

  return state.libraryTracks;
};

const getNextTrackIndex = (
  tracks: Track[],
  currentIndex: number,
  shuffleEnabled: boolean,
  repeatMode: RepeatMode,
  shuffleHistoryIds: string[]
) => {
  if (shuffleEnabled && tracks.length > 1) {
    const unplayedCandidates = tracks
      .map((track, index) => ({ track, index }))
      .filter(
        ({ index, track }) => index !== currentIndex && !shuffleHistoryIds.includes(track.id)
      );
    const candidates =
      unplayedCandidates.length > 0
        ? unplayedCandidates.map(({ index }) => index)
        : tracks.map((_, index) => index).filter((index) => index !== currentIndex);
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const nextIndex = currentIndex + 1;
  if (nextIndex < tracks.length) return nextIndex;
  return repeatMode === 'all' ? 0 : -1;
};

export const createPlaybackActions = (
  set: PlayerStoreSet,
  get: () => PlayerState
): Pick<
  PlayerState,
  | 'setTrack'
  | 'playPreviousTrack'
  | 'playNextTrack'
  | 'toggleShuffle'
  | 'cycleRepeatMode'
  | 'togglePlay'
  | 'setVolume'
  | 'setSeek'
  | 'fastSeek'
  | 'updateProgress'
> => {
  let audioLoadRequestId = 0;

  return {
    setTrack: (track, context = get().playbackContext) => {
      const requestId = ++audioLoadRequestId;
      if (!track.fileData && track.source === 'local') {
        set({ playbackError: null });
        void libraryDatabase
          .getAudio(track.id)
          .then((fileData) => {
            if (requestId !== audioLoadRequestId) return;
            if (!fileData) {
              const error = new Error('Local audio data is missing from IndexedDB.');
              reportClientError('persistence', 'playback-load', error);
              set({
                playbackError: 'No se encontró el archivo de audio local.',
              });
              return;
            }
            get().setTrack({ ...track, fileData }, context);
          })
          .catch((error: unknown) => {
            if (requestId !== audioLoadRequestId) return;
            reportClientError('persistence', 'playback-load', error);
            set({ playbackError: 'No se pudo acceder al archivo de audio local.' });
          });
        return;
      }

      const {
        howl: oldHowl,
        objectUrl,
        mediaSource,
        gainNode,
        compressor,
        analyzer,
        eqInput,
        eqOutput,
        eqFilters,
        audioCleanup,
        audioWatchdogId,
      } = get();
      set({ howl: null, isPlaying: false });
      oldHowl?.stop();
      oldHowl?.unload();

      try {
        audioCleanup?.();
      } catch (error) {
        void error;
      }
      disconnectAudioNode(mediaSource);
      disconnectAudioNode(gainNode);
      disconnectAudioNode(compressor);
      disconnectAudioNode(analyzer);
      disconnectAudioNode(eqInput);
      disconnectAudioNode(eqOutput);
      eqFilters.forEach(disconnectAudioNode);
      if (audioWatchdogId) clearInterval(audioWatchdogId);
      try {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      } catch (error) {
        void error;
      }

      set({
        howl: null,
        isPlaying: false,
        playbackError: null,
        analyzer: null,
        mediaSource: null,
        gainNode: null,
        compressor: null,
        eqInput: null,
        eqOutput: null,
        eqFilters: [],
        connectedMediaNode: null,
        objectUrl: null,
        audioCleanup: null,
        audioWatchdogId: null,
        seek: 0,
        duration: 0,
      });

      const trackSource = getTrackSource(track);
      if (!trackSource) return;

      const activeUrl = trackSource.src;
      let activeHowl: Howl | null = null;
      const handlePlaybackFailure = () => {
        if (get().howl !== activeHowl) return;

        const {
          audioCleanup: cleanup,
          mediaSource: currentMediaSource,
          gainNode: currentGainNode,
          compressor: currentCompressor,
          analyzer: currentAnalyzer,
          eqInput: currentEqInput,
          eqOutput: currentEqOutput,
          eqFilters: currentEqFilters,
          audioWatchdogId: currentWatchdogId,
        } = get();

        activeHowl?.unload();
        cleanup?.();
        disconnectAudioNode(currentMediaSource);
        disconnectAudioNode(currentGainNode);
        disconnectAudioNode(currentCompressor);
        disconnectAudioNode(currentAnalyzer);
        disconnectAudioNode(currentEqInput);
        disconnectAudioNode(currentEqOutput);
        currentEqFilters.forEach(disconnectAudioNode);
        if (currentWatchdogId) clearInterval(currentWatchdogId);
        if (trackSource.isObjectUrl) URL.revokeObjectURL(activeUrl);

        set({
          howl: null,
          isPlaying: false,
          playbackError: 'No se pudo reproducir esta canción. Pulsa Play para reintentar.',
          duration: 0,
          analyzer: null,
          mediaSource: null,
          gainNode: null,
          compressor: null,
          eqInput: null,
          eqOutput: null,
          eqFilters: [],
          connectedMediaNode: null,
          objectUrl: null,
          audioCleanup: null,
          audioWatchdogId: null,
        });
      };

      const newHowl = new Howl({
        src: [activeUrl],
        format: trackSource.format ? [trackSource.format] : undefined,
        html5: true,
        volume: 1,
        onplay: () => {
          if (get().howl !== newHowl) return;
          set({ isPlaying: true, playbackError: null, duration: newHowl.duration() });

          try {
            const { audioWatchdogId: existingWatchdogId } = get();
            if (existingWatchdogId) clearInterval(existingWatchdogId);
          } catch (error) {
            void error;
          }

          const node = (newHowl as unknown as HowlInternal)._sounds?.[0]?._node;
          if (!node) return;

          try {
            const ctx = Howler.ctx;
            const {
              connectedMediaNode: existingConnectedNode,
              mediaSource: existingMediaSource,
              gainNode: existingGainNode,
              compressor: existingCompressor,
              analyzer: existingAnalyzer,
            } = get();

            if (existingConnectedNode === node && existingMediaSource) {
              set({ objectUrl: trackSource.isObjectUrl ? activeUrl : null });
              return;
            }

            if (existingConnectedNode && existingConnectedNode !== node) {
              disconnectAudioNode(existingMediaSource);
              disconnectAudioNode(existingGainNode);
              disconnectAudioNode(existingCompressor);
              disconnectAudioNode(existingAnalyzer);
              disconnectAudioNode(get().eqInput);
              disconnectAudioNode(get().eqOutput);
              get().eqFilters.forEach(disconnectAudioNode);
            }

            const mediaSourceNode =
              mediaSourceNodes.get(node) ?? ctx.createMediaElementSource(node);
            mediaSourceNodes.set(node, mediaSourceNode);

            const onPause = () =>
              debugAudio('[audio-event] pause', { currentTime: node.currentTime });
            const onEnded = () =>
              debugAudio('[audio-event] ended', { currentTime: node.currentTime });
            const onStalled = () =>
              debugAudio('[audio-event] stalled', { currentTime: node.currentTime });
            const onSuspend = () =>
              debugAudio('[audio-event] suspend', { currentTime: node.currentTime });
            const onError = (event: Event) =>
              reportClientError('audio', 'audio-element-error', event);

            try {
              node.addEventListener('pause', onPause);
              node.addEventListener('ended', onEnded);
              node.addEventListener('stalled', onStalled);
              node.addEventListener('suspend', onSuspend);
              node.addEventListener('error', onError as EventListener);
            } catch (error) {
              void error;
            }

            const cleanupListeners = () => {
              try {
                node.removeEventListener('pause', onPause);
              } catch (error) {
                void error;
              }
              try {
                node.removeEventListener('ended', onEnded);
              } catch (error) {
                void error;
              }
              try {
                node.removeEventListener('stalled', onStalled);
              } catch (error) {
                void error;
              }
              try {
                node.removeEventListener('suspend', onSuspend);
              } catch (error) {
                void error;
              }
              try {
                node.removeEventListener('error', onError as EventListener);
              } catch (error) {
                void error;
              }
            };

            const gainNode = ctx.createGain();
            gainNode.gain.value = get().volume ?? 0.5;

            const compressor = ctx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-6, ctx.currentTime);
            compressor.knee.setValueAtTime(30, ctx.currentTime);
            compressor.ratio.setValueAtTime(12, ctx.currentTime);
            compressor.attack.setValueAtTime(0.003, ctx.currentTime);
            compressor.release.setValueAtTime(0.25, ctx.currentTime);

            const analyzer = Howler.ctx.createAnalyser();
            analyzer.fftSize = 256;

            const {
              input: eqInput,
              output: eqOutput,
              nodes: eqNodes,
            } = buildEqFilters(Howler.ctx, get().eqBands);

            mediaSourceNode.connect(gainNode);
            gainNode.connect(compressor);
            compressor.connect(eqInput);
            eqOutput.connect(analyzer);
            analyzer.connect(Howler.ctx.destination);

            set({
              analyzer,
              gainNode,
              compressor,
              eqInput,
              eqOutput,
              eqFilters: eqNodes,
              mediaSource: mediaSourceNode,
              connectedMediaNode: node,
              objectUrl: trackSource.isObjectUrl ? activeUrl : null,
              audioCleanup: cleanupListeners,
            });

            applyEqBandsToFilters(eqNodes, get().eqBands, get().eqEnabled);

            try {
              const debugWindow = window as AudioDebugWindow;
              debugWindow.__musie_debug = debugWindow.__musie_debug || {};
              debugWindow.__musie_debug.analyzer = analyzer;
              debugWindow.__musie_debug.mediaNode = node;
              debugWindow.__musie_debug.source = mediaSourceNode;
              debugAudio('[audio-event] onplay - debug refs exposed', {
                currentTime: node.currentTime,
                src: activeUrl,
              });
            } catch (error) {
              void error;
            }

            try {
              const watchdogId = setInterval(() => {
                try {
                  if (Howler.ctx && Howler.ctx.state === 'suspended') {
                    Howler.ctx.resume().catch(() => {});
                    debugAudio('[audio-watchdog] attempted resume');
                  }
                } catch (error) {
                  void error;
                }
              }, 3000);
              set({ audioWatchdogId: Number(watchdogId) });
            } catch (error) {
              void error;
            }
          } catch (error) {
            reportClientError('audio', 'audio-graph-setup', error);
          }
        },
        onpause: () => {
          if (get().howl !== newHowl) return;
          try {
            const { audioWatchdogId: existingWatchdogId } = get();
            if (existingWatchdogId) clearInterval(existingWatchdogId);
          } catch (error) {
            void error;
          }
          const pausedSeek = newHowl.seek();
          set({
            isPlaying: false,
            seek: typeof pausedSeek === 'number' ? pausedSeek : get().seek,
            audioWatchdogId: null,
          });
        },
        onend: () => {
          if (get().howl !== newHowl) return;
          try {
            const { audioWatchdogId: existingWatchdogId } = get();
            if (existingWatchdogId) clearInterval(existingWatchdogId);
          } catch (error) {
            void error;
          }
          if (get().repeatMode === 'one') {
            set({ isPlaying: false, seek: 0, audioWatchdogId: null });
            get().setTrack(track);
            return;
          }
          set({ isPlaying: false, seek: 0, audioWatchdogId: null });
          void get().playNextTrack();
        },
        onloaderror: (_id, error) => {
          if (get().howl !== newHowl) return;
          reportClientError('audio', 'playback-load', error);
          handlePlaybackFailure();
        },
        onplayerror: (_id, error) => {
          if (get().howl !== newHowl) return;
          reportClientError('audio', 'playback-start', error);
          handlePlaybackFailure();
        },
        onload: () => {
          if (get().howl !== newHowl) return;
          const duration = newHowl.duration();
          set({ duration });
          if (Number.isFinite(duration) && duration > 0) {
            get().updateTrackMetadata(track.id, { durationSeconds: duration });
          }
        },
      });
      activeHowl = newHowl;

      const contextTracks = context === 'playlist' ? get().playlistTracks : get().libraryTracks;
      const playbackIndex =
        context === 'playlist'
          ? contextTracks.findIndex((item) => item.id === track.id)
          : getLibraryTrackIds(get()).indexOf(track.id);
      const previousState = get();
      const shuffleHistoryIds =
        previousState.shuffleEnabled && previousState.playbackContext === context
          ? [...new Set([...previousState.shuffleHistoryIds, track.id])]
          : previousState.shuffleEnabled
            ? [track.id]
            : [];

      set({
        currentTrack: track,
        playbackContext: context,
        playbackIndex: playbackIndex >= 0 ? playbackIndex : null,
        lastTrack: track,
        shuffleHistoryIds,
        howl: newHowl,
        isPlaying: true,
        objectUrl: trackSource.isObjectUrl ? activeUrl : null,
      });
      if (Howler.ctx?.state === 'suspended') void Howler.ctx.resume();
      newHowl.play();
    },

    playPreviousTrack: async () => {
      const state = get();
      if (state.playbackContext === 'library' && usesIndexedLibrary(state)) {
        const trackIds = getLibraryTrackIds(state);
        if (trackIds.length === 0) return;

        if (state.shuffleEnabled && state.shuffleHistoryIds.length > 1) {
          const currentHistoryIndex = state.shuffleHistoryIds.lastIndexOf(
            state.currentTrack?.id ?? ''
          );
          const previousHistoryId =
            state.shuffleHistoryIds[currentHistoryIndex > 0 ? currentHistoryIndex - 1 : -1];
          if (previousHistoryId) {
            const previousTrack = await resolveLibraryTrackById(previousHistoryId, get, set);
            if (previousTrack) {
              set((currentState) => ({
                shuffleHistoryIds: currentState.shuffleHistoryIds.slice(0, currentHistoryIndex),
              }));
              get().setTrack(previousTrack);
              return;
            }
          }
        }

        const currentIndex = state.currentTrack ? trackIds.indexOf(state.currentTrack.id) : -1;
        const navigationIndex = currentIndex >= 0 ? currentIndex : (state.playbackIndex ?? -1) - 1;
        if (navigationIndex === -1) return;

        const previousIndex = (navigationIndex - 1 + trackIds.length) % trackIds.length;
        const previousTrackId = trackIds[previousIndex];
        if (!previousTrackId) return;
        const previousTrack = await resolveLibraryTrackById(previousTrackId, get, set);
        if (previousTrack) get().setTrack(previousTrack);
        return;
      }

      const { libraryTracks, playlistTracks, currentTrack } = get();
      const activeTracks = getTrackListByPlaybackContext({
        libraryTracks,
        playlistTracks,
        playbackContext: get().playbackContext,
      });
      if (activeTracks.length === 0) return;

      if (get().shuffleEnabled && get().shuffleHistoryIds.length > 1) {
        const currentHistoryIndex = get().shuffleHistoryIds.lastIndexOf(currentTrack?.id ?? '');
        const previousHistoryId =
          get().shuffleHistoryIds[currentHistoryIndex > 0 ? currentHistoryIndex - 1 : -1];
        const previousTrack = activeTracks.find((track) => track.id === previousHistoryId);

        if (previousTrack) {
          set((state) => ({
            shuffleHistoryIds: state.shuffleHistoryIds.slice(0, currentHistoryIndex),
          }));
          get().setTrack(previousTrack);
          return;
        }
      }

      const currentIndex = getTrackIndex(activeTracks, currentTrack);
      const navigationIndex = currentIndex >= 0 ? currentIndex : (get().playbackIndex ?? -1) - 1;
      if (navigationIndex === -1) return;

      const previousIndex = (navigationIndex - 1 + activeTracks.length) % activeTracks.length;
      get().setTrack(activeTracks[previousIndex]);
    },

    playNextTrack: async () => {
      const state = get();
      if (state.playbackContext === 'library' && usesIndexedLibrary(state)) {
        const trackIds = getLibraryTrackIds(state);
        if (trackIds.length === 0) return;

        const currentIndex = state.currentTrack ? trackIds.indexOf(state.currentTrack.id) : -1;
        if (
          currentIndex < 0 &&
          !state.shuffleEnabled &&
          state.playbackIndex !== null &&
          state.playbackIndex !== undefined
        ) {
          const trackId = trackIds[Math.min(state.playbackIndex, trackIds.length - 1)];
          if (trackId) {
            const track = await resolveLibraryTrackById(trackId, get, set);
            if (track) get().setTrack(track);
          }
          return;
        }
        const navigationIndex = currentIndex >= 0 ? currentIndex : (state.playbackIndex ?? -1) - 1;
        if (navigationIndex === -1) return;

        const history = new Set(state.shuffleHistoryIds);
        const hasCompletedShuffleCycle =
          state.shuffleEnabled &&
          trackIds.length > 1 &&
          trackIds.every((trackId) => history.has(trackId));
        const effectiveShuffleHistory = hasCompletedShuffleCycle
          ? state.currentTrack
            ? [state.currentTrack.id]
            : []
          : state.shuffleHistoryIds;
        const nextTrackId = getNextLibraryTrackId(
          trackIds,
          navigationIndex,
          state.shuffleEnabled,
          state.repeatMode,
          effectiveShuffleHistory
        );
        if (!nextTrackId) {
          get().howl?.stop();
          set({
            isPlaying: false,
            playbackError: null,
            seek: 0,
            audioWatchdogId: null,
          });
          return;
        }
        if (hasCompletedShuffleCycle) {
          const activeTrackIds = new Set(trackIds);
          set({
            shuffleHistoryIds: effectiveShuffleHistory.filter((trackId) =>
              activeTrackIds.has(trackId)
            ),
          });
        }
        const nextTrack = await resolveLibraryTrackById(nextTrackId, get, set);
        if (nextTrack) get().setTrack(nextTrack);
        return;
      }

      const {
        libraryTracks,
        playlistTracks,
        currentTrack,
        shuffleEnabled,
        shuffleHistoryIds,
        repeatMode,
      } = get();
      const activeTracks = getTrackListByPlaybackContext({
        libraryTracks,
        playlistTracks,
        playbackContext: get().playbackContext,
      });
      if (activeTracks.length === 0) return;

      const currentIndex = getTrackIndex(activeTracks, currentTrack);
      if (
        currentIndex < 0 &&
        !shuffleEnabled &&
        get().playbackIndex !== null &&
        get().playbackIndex !== undefined
      ) {
        const playbackIndex = get().playbackIndex;
        if (playbackIndex === null) return;
        const nextIndex = Math.min(playbackIndex, activeTracks.length - 1);
        get().setTrack(activeTracks[nextIndex]);
        return;
      }
      const navigationIndex = currentIndex >= 0 ? currentIndex : (get().playbackIndex ?? -1) - 1;
      if (navigationIndex === -1) return;

      const activeTrackIds = new Set(activeTracks.map((track) => track.id));
      const hasCompletedShuffleCycle =
        shuffleEnabled &&
        activeTracks.length > 1 &&
        activeTracks.every((track) => shuffleHistoryIds.includes(track.id));
      const effectiveShuffleHistory = hasCompletedShuffleCycle
        ? currentTrack
          ? [currentTrack.id]
          : []
        : shuffleHistoryIds;

      const nextIndex = getNextTrackIndex(
        activeTracks,
        navigationIndex,
        shuffleEnabled,
        repeatMode,
        effectiveShuffleHistory
      );
      if (nextIndex < 0) {
        get().howl?.stop();
        set({
          isPlaying: false,
          playbackError: null,
          seek: 0,
          audioWatchdogId: null,
        });
        return;
      }
      if (hasCompletedShuffleCycle) {
        set({
          shuffleHistoryIds: effectiveShuffleHistory.filter((trackId) =>
            activeTrackIds.has(trackId)
          ),
        });
      }
      get().setTrack(activeTracks[nextIndex]);
    },

    toggleShuffle: () => {
      set((state) => ({
        shuffleEnabled: !state.shuffleEnabled,
        shuffleHistoryIds:
          !state.shuffleEnabled && state.currentTrack ? [state.currentTrack.id] : [],
      }));
    },

    cycleRepeatMode: () => {
      set((state) => ({
        repeatMode: state.repeatMode === 'off' ? 'all' : state.repeatMode === 'all' ? 'one' : 'off',
      }));
    },

    togglePlay: () => {
      const { howl, isPlaying, currentTrack, playbackContext, seek } = get();
      if (!howl) {
        if (currentTrack) {
          get().setTrack(currentTrack, playbackContext);
          const restoredHowl = get().howl;
          if (restoredHowl && seek > 0) {
            restoredHowl.seek(seek);
            set({ seek });
          }
        }
        return;
      }

      if (isPlaying) {
        howl.pause();
      } else {
        if (howl.playing()) return;
        if (Howler.ctx.state === 'suspended') Howler.ctx.resume();
        howl.play();
      }
    },

    setVolume: (val) => {
      const { howl, gainNode } = get();

      if (gainNode) {
        try {
          gainNode.gain.value = val;
        } catch {
          /* empty */
        }
      } else if (howl) {
        howl.volume(Math.min(val, 1));
      }

      set({ volume: val });
    },

    setSeek: (val) => {
      const { howl, duration } = get();
      if (howl) {
        const nextSeek = clampSeekValue(val, duration);
        howl.seek(nextSeek);
        set({ seek: nextSeek });
      }
    },

    fastSeek: (val) => {
      const { howl, duration } = get();
      if (!howl) return;

      const nextSeek = clampSeekValue(val, duration);

      try {
        const node = (howl as unknown as HowlInternal)._sounds?.[0]?._node;
        if (node && typeof (node as unknown as HTMLMediaElement).fastSeek === 'function') {
          try {
            (node as unknown as HTMLMediaElement).fastSeek(nextSeek);
            set({ seek: nextSeek });
            return;
          } catch (error) {
            debugAudio('fastSeek failed, falling back to howl.seek()', error);
          }
        }
      } catch (error) {
        debugAudio('error accessing audio node for fastSeek', error);
      }

      try {
        howl.seek(nextSeek);
        set({ seek: nextSeek });
      } catch (error) {
        debugAudio('howl.seek failed in fastSeek', error);
      }
    },

    updateProgress: () => {
      const { howl, isPlaying } = get();
      if (howl && isPlaying) {
        const seek = howl.seek();
        if (typeof seek === 'number') set({ seek });
      }
    },
  };
};
