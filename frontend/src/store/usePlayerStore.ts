import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Howl } from 'howler';
import type { Track } from '../types/track';
import type { AlbumCollection } from '../types/album';
import type { PlaylistCollection } from '../types/playlist';
import heroThumbnail from '../assets/hero.png';
import {
  DEFAULT_EQ_BANDS,
  DEFAULT_EQ_PRESET,
  type EqBand,
  type EqPresetName,
  getEqPreset,
  applyEqBandsToFilters,
} from './eq';
import { optimizeCoverUrl, readTrackMetadata } from './trackMetadata';
import {
  type PlaybackContext,
  type RepeatMode,
  type PersistedPlayerState,
  MAX_CACHED_LIBRARY_TRACKS,
  PERSISTED_STATE_VERSION,
  createPersistedPlayerState,
  migratePersistedPlayerState,
  mergePersistedPlayerState,
  markLibraryCatalogCompacted,
  markLibraryCatalogUncompacted,
  normalizePlaylist,
  normalizeTrackIds,
  playerStorage,
} from './playerPersistence';
import { cleanupAudioResources, createPlaybackActions } from './playerPlayback';
import { libraryDatabase, type TrackMetadataUpdate } from './libraryDatabase';
import { reportClientError, type ErrorContext } from '../services/errorReporter';

export interface PlayerState {
  libraryTracks: Track[];
  libraryTrackIds: string[];
  playlistTracks: Track[];
  favoriteTrackIds: string[];
  currentTrack: Track | null;
  playbackContext: PlaybackContext;
  playbackIndex: number | null;
  lastTrack: Track | null;
  isPlaying: boolean;
  playbackError: string | null;
  volume: number;
  seek: number;
  duration: number;
  howl: Howl | null;
  analyzer: AnalyserNode | null;
  mediaSource: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  compressor: DynamicsCompressorNode | null;
  eqInput: GainNode | null;
  eqOutput: GainNode | null;
  eqFilters: BiquadFilterNode[];
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  shuffleHistoryIds: string[];
  repeatMode: RepeatMode;
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
  objectUrl: string | null;
  connectedMediaNode: HTMLAudioElement | null;
  audioCleanup?: (() => void) | null;
  audioWatchdogId?: number | null;
  addSongs: (files: File[]) => Promise<void>;
  optimizeStoredCovers: () => Promise<void>;
  updateTrackMetadata: (
    trackId: string,
    metadata: Partial<
      Pick<Track, 'coverUrl' | 'durationSeconds' | 'lastPlayedAt' | 'playCount' | 'lyrics'>
    >
  ) => void;
  clearLibrary: () => void;
  clearPlaylist: () => void;
  addToPlaylist: (track: Track) => void;
  addTrackNext: (track: Track) => void;
  removeFromPlaylist: (trackId: string) => void;
  movePlaylistTrack: (draggedTrackId: string, targetTrackId: string) => void;
  movePlaylistTrackToEnd: (draggedTrackId: string) => void;
  isTrackFavorite: (trackId: string) => boolean;
  toggleTrackFavorite: (trackId: string) => void;
  clearFavorites: () => void;
  setTrack: (track: Track, context?: PlaybackContext) => void;
  playPreviousTrack: () => Promise<void>;
  playNextTrack: () => Promise<void>;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  createAlbum: (album: Omit<AlbumCollection, 'id' | 'createdAt'>) => void;
  updateAlbum: (albumId: string, album: Partial<Omit<AlbumCollection, 'id'>>) => void;
  deleteAlbum: (albumId: string) => void;
  createPlaylist: (playlist: Omit<PlaylistCollection, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updatePlaylist: (
    playlistId: string,
    playlist: Partial<Omit<PlaylistCollection, 'id' | 'createdAt'>>
  ) => void;
  deletePlaylist: (playlistId: string) => void;
  restorePlaylist: (playlist: PlaylistCollection) => void;
  duplicatePlaylist: (playlistId: string) => void;
  loadPlaylist: (playlistId: string) => Promise<void>;
  appendPlaylistToQueue: (playlistId: string) => Promise<void>;
  addPlaylistNext: (playlistId: string) => Promise<void>;
  removeUnavailableFromPlaylist: (playlistId: string) => void;
  movePlaylistCollectionTrack: (
    playlistId: string,
    trackId: string,
    direction: 'up' | 'down'
  ) => void;
  clearUpcomingTracks: () => void;
  togglePlay: () => void;
  setVolume: (val: number) => void;
  setSeek: (val: number) => void;
  fastSeek: (val: number) => void;
  updateProgress: () => void;
  setEqPreset: (preset: EqPresetName) => void;
  updateEqBand: (bandIndex: number, gain: number) => void;
  setEqEnabled: (enabled: boolean) => void;
  resetEq: () => void;
}

export type { PlaybackContext, RepeatMode } from './playerPersistence';

const moveArrayItem = <T>(items: T[], fromIndex: number, toIndex: number) => {
  if (fromIndex === toIndex) return items;
  const nextItems = [...items];
  const [movedItem] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, movedItem);
  return nextItems;
};

const mapWithConcurrency = async <T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
) => {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));

  return results;
};

const stripTrackFile = (track: Track): Omit<Track, 'fileData'> => {
  const metadata = { ...track };
  delete metadata.fileData;
  return metadata;
};

const reportLibraryDatabaseError = (error: unknown, context: ErrorContext = 'library-update') => {
  reportClientError('persistence', context, error);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('musie-storage-error'));
  }
};

const persistLibraryDatabaseWrite = (
  write: () => Promise<void>,
  context: ErrorContext = 'library-update'
) => {
  if (!libraryDatabase.isSupported()) return;
  void write().catch((error: unknown) => reportLibraryDatabaseError(error, context));
};

const resolveTracksByIds = (
  trackIds: string[],
  cachedTracks: Track[]
): Track[] | Promise<Track[]> => {
  const tracksById = new Map(cachedTracks.map((track) => [track.id, track]));
  const missingTrackIds = trackIds.filter((trackId) => !tracksById.has(trackId));

  const orderedTracks = () =>
    trackIds
      .map((trackId) => tracksById.get(trackId))
      .filter((track): track is Track => Boolean(track));

  if (missingTrackIds.length === 0) return orderedTracks();
  if (!libraryDatabase.isSupported()) {
    reportLibraryDatabaseError(
      new Error('IndexedDB is unavailable for tracks outside the in-memory library page.'),
      'library-page'
    );
    return orderedTracks();
  }

  return libraryDatabase
    .getTracksByIds(missingTrackIds)
    .then((tracks) => {
      tracks.forEach((track) => tracksById.set(track.id, track));
      return orderedTracks();
    })
    .catch((error: unknown) => {
      reportLibraryDatabaseError(error, 'library-page');
      return orderedTracks();
    });
};

const applyResolvedTracks = (
  tracks: Track[] | Promise<Track[]>,
  apply: (resolvedTracks: Track[]) => void
): Promise<void> => {
  if (Array.isArray(tracks)) {
    apply(tracks);
    return Promise.resolve();
  }
  return tracks.then(apply);
};

const pendingTrackMetadataUpdates = new Map<string, TrackMetadataUpdate['metadata']>();
let trackMetadataFlushTimer: ReturnType<typeof setTimeout> | null = null;

const flushTrackMetadataUpdates = () => {
  if (trackMetadataFlushTimer) {
    clearTimeout(trackMetadataFlushTimer);
    trackMetadataFlushTimer = null;
  }
  if (pendingTrackMetadataUpdates.size === 0) return;
  if (!libraryDatabase.isSupported()) {
    pendingTrackMetadataUpdates.clear();
    return;
  }

  const updates = Array.from(pendingTrackMetadataUpdates, ([trackId, metadata]) => ({
    trackId,
    metadata,
  }));
  pendingTrackMetadataUpdates.clear();
  persistLibraryDatabaseWrite(() => libraryDatabase.updateTrackMetadataBatch(updates));
};

const scheduleTrackMetadataUpdate = (
  trackId: string,
  metadata: TrackMetadataUpdate['metadata']
) => {
  if (!libraryDatabase.isSupported()) return;
  const previous = pendingTrackMetadataUpdates.get(trackId);
  pendingTrackMetadataUpdates.set(trackId, { ...previous, ...metadata });
  if (trackMetadataFlushTimer) return;
  trackMetadataFlushTimer = setTimeout(flushTrackMetadataUpdates, 100);
};

export const usePlayerStore = create<PlayerState>()(
  persist<PlayerState, [], [], PersistedPlayerState>(
    (set, get) => ({
      ...createPlaybackActions(set, get),
      libraryTracks: [],
      libraryTrackIds: [],
      playlistTracks: [],
      favoriteTrackIds: [],
      currentTrack: null,
      playbackContext: 'library' as PlaybackContext,
      playbackIndex: null,
      lastTrack: null,
      isPlaying: false,
      playbackError: null,
      volume: 0.5,
      seek: 0,
      duration: 0,
      howl: null,
      analyzer: null,
      mediaSource: null,
      gainNode: null,
      compressor: null,
      eqInput: null,
      eqOutput: null,
      eqFilters: [],
      eqBands: DEFAULT_EQ_BANDS,
      eqPreset: DEFAULT_EQ_PRESET,
      eqEnabled: true,
      shuffleEnabled: false,
      shuffleHistoryIds: [],
      repeatMode: 'off' as RepeatMode,
      albums: [],
      playlists: [],
      objectUrl: null,
      connectedMediaNode: null,
      audioCleanup: null,
      audioWatchdogId: null,

      addSongs: async (files) => {
        const newTracks = await mapWithConcurrency(files, 2, async (file) => {
          const metadata = await readTrackMetadata(file);
          const coverUrl = await optimizeCoverUrl(metadata.coverUrl || heroThumbnail);

          return {
            id: crypto.randomUUID(),
            title: metadata.title || file.name.replace(/\.[^/.]+$/, ''),
            artist: metadata.artist || 'Archivo Local',
            album: metadata.album,
            albumArtist: metadata.albumArtist,
            genre: metadata.genre,
            year: metadata.year,
            coverUrl,
            audioUrl: '',
            fileData: file,
            durationSeconds: metadata.durationSeconds,
            addedAt: Date.now(),
            source: 'local' as const,
          };
        });
        let audioStoredInDatabase = false;
        let fallbackDatabaseTracks: Track[] | null = null;
        if (libraryDatabase.isSupported()) {
          try {
            await libraryDatabase.putTracksAndAudioBatch(newTracks);
            audioStoredInDatabase = true;
          } catch (error) {
            reportLibraryDatabaseError(error, 'library-import');
            try {
              fallbackDatabaseTracks = await libraryDatabase.getAllTracks();
            } catch (readError) {
              reportLibraryDatabaseError(readError, 'library-page');
              throw new Error(
                'Could not recover the library metadata after an IndexedDB write failed.',
                {
                  cause: readError,
                }
              );
            }
          }
        }
        const tracksForStore = audioStoredInDatabase ? newTracks.map(stripTrackFile) : newTracks;
        const catalogIsCompacted = audioStoredInDatabase;
        if (catalogIsCompacted) markLibraryCatalogCompacted();
        if (!audioStoredInDatabase) {
          const currentState = get();
          const currentTrackIds =
            currentState.libraryTrackIds.length >= currentState.libraryTracks.length
              ? currentState.libraryTrackIds
              : currentState.libraryTracks.map((track) => track.id);
          const hasCompactLibrary =
            currentState.libraryTrackIds.length > currentState.libraryTracks.length;
          if (hasCompactLibrary && !fallbackDatabaseTracks) {
            throw new Error('The compacted library is unavailable for a safe import fallback.');
          }
          if (fallbackDatabaseTracks) {
            const recoveredTrackIds = new Set([
              ...fallbackDatabaseTracks.map((track) => track.id),
              ...currentState.libraryTracks.map((track) => track.id),
            ]);
            if (currentTrackIds.some((trackId) => !recoveredTrackIds.has(trackId))) {
              throw new Error('The full library metadata could not be recovered from IndexedDB.');
            }
            markLibraryCatalogUncompacted();
          }
        }
        set((state) => {
          const currentTrackIds =
            state.libraryTrackIds.length >= state.libraryTracks.length
              ? state.libraryTrackIds
              : state.libraryTracks.map((track) => track.id);
          const importedTrackIds = tracksForStore.map((track) => track.id);
          const libraryTrackIds = Array.from(new Set([...currentTrackIds, ...importedTrackIds]));
          const libraryTrackMap = fallbackDatabaseTracks
            ? new Map(
                [...fallbackDatabaseTracks, ...state.libraryTracks, ...newTracks].map((track) => [
                  track.id,
                  track,
                ])
              )
            : null;

          return {
            libraryTracks: libraryTrackMap
              ? Array.from(libraryTrackMap.values())
              : catalogIsCompacted
                ? [...state.libraryTracks, ...tracksForStore].slice(-MAX_CACHED_LIBRARY_TRACKS)
                : [...state.libraryTracks, ...tracksForStore],
            libraryTrackIds,
          };
        });
      },

      optimizeStoredCovers: async () => {
        const { libraryTracks, playlistTracks, lastTrack } = get();
        const tracks = Array.from(
          new Map(
            [...libraryTracks, ...playlistTracks, ...(lastTrack ? [lastTrack] : [])].map(
              (track) => [track.id, track]
            )
          ).values()
        ).filter(
          (track) => track.coverUrl.startsWith('data:image/') && track.coverUrl.length > 350 * 1024
        );

        const optimizedTracks = await mapWithConcurrency(tracks, 2, async (track) => ({
          id: track.id,
          coverUrl: await optimizeCoverUrl(track.coverUrl),
        }));
        const optimizedById = new Map(
          optimizedTracks
            .filter(({ coverUrl }, index) => coverUrl.length < tracks[index].coverUrl.length)
            .map(({ id, coverUrl }) => [id, coverUrl])
        );

        if (optimizedById.size === 0) return;

        const updateCovers = (tracksToUpdate: Track[]) =>
          tracksToUpdate.map((track) => {
            const coverUrl = optimizedById.get(track.id);
            return coverUrl ? { ...track, coverUrl } : track;
          });

        set((state) => ({
          libraryTracks: updateCovers(state.libraryTracks),
          playlistTracks: updateCovers(state.playlistTracks),
          currentTrack: state.currentTrack
            ? updateCovers([state.currentTrack])[0]
            : state.currentTrack,
          lastTrack: state.lastTrack ? updateCovers([state.lastTrack])[0] : state.lastTrack,
        }));
        optimizedTracks.forEach(({ id, coverUrl }) => {
          if (optimizedById.has(id)) scheduleTrackMetadataUpdate(id, { coverUrl });
        });
      },

      updateTrackMetadata: (trackId, metadata) => {
        scheduleTrackMetadataUpdate(trackId, metadata);
        set((state) => {
          const updateTracks = (tracks: Track[]) =>
            tracks.map((track) => (track.id === trackId ? { ...track, ...metadata } : track));
          const currentTrack =
            state.currentTrack?.id === trackId
              ? { ...state.currentTrack, ...metadata }
              : state.currentTrack;
          const lastTrack =
            state.lastTrack?.id === trackId ? { ...state.lastTrack, ...metadata } : state.lastTrack;

          return {
            libraryTracks: updateTracks(state.libraryTracks),
            playlistTracks: updateTracks(state.playlistTracks),
            currentTrack,
            lastTrack,
          };
        });
      },

      clearLibrary: () => {
        const { libraryTracks, libraryTrackIds, playlistTracks, currentTrack } = get();
        persistLibraryDatabaseWrite(() => libraryDatabase.clearLibraryTracks());
        const currentTrackInLibrary = currentTrack
          ? libraryTrackIds.includes(currentTrack.id) ||
            libraryTracks.some((track) => track.id === currentTrack.id)
          : false;
        const currentTrackInPlaylist = currentTrack
          ? playlistTracks.some((track) => track.id === currentTrack.id)
          : false;
        const shouldStopPlayback = currentTrackInLibrary && !currentTrackInPlaylist;

        if (shouldStopPlayback) {
          cleanupAudioResources(get());
        }

        set((state) => ({
          libraryTracks: [],
          libraryTrackIds: [],
          albums: [],
          favoriteTrackIds: state.favoriteTrackIds.filter((favoriteTrackId) =>
            state.playlistTracks.some((track) => track.id === favoriteTrackId)
          ),
          currentTrack: shouldStopPlayback ? null : state.currentTrack,
          lastTrack: shouldStopPlayback ? null : state.lastTrack,
          isPlaying: shouldStopPlayback ? false : state.isPlaying,
          seek: shouldStopPlayback ? 0 : state.seek,
          duration: shouldStopPlayback ? 0 : state.duration,
          analyzer: shouldStopPlayback ? null : state.analyzer,
          howl: shouldStopPlayback ? null : state.howl,
          mediaSource: shouldStopPlayback ? null : state.mediaSource,
          gainNode: shouldStopPlayback ? null : state.gainNode,
          compressor: shouldStopPlayback ? null : state.compressor,
          eqInput: shouldStopPlayback ? null : state.eqInput,
          eqOutput: shouldStopPlayback ? null : state.eqOutput,
          eqFilters: shouldStopPlayback ? [] : state.eqFilters,
          objectUrl: shouldStopPlayback ? null : state.objectUrl,
          connectedMediaNode: shouldStopPlayback ? null : state.connectedMediaNode,
          audioCleanup: shouldStopPlayback ? null : state.audioCleanup,
          audioWatchdogId: shouldStopPlayback ? null : state.audioWatchdogId,
        }));
      },

      clearPlaylist: () => {
        const { currentTrack, playlistTracks, libraryTracks, libraryTrackIds } = get();
        const currentTrackInPlaylist = currentTrack
          ? playlistTracks.some((track) => track.id === currentTrack.id)
          : false;
        const currentTrackInLibrary = currentTrack
          ? libraryTrackIds.includes(currentTrack.id) ||
            libraryTracks.some((track) => track.id === currentTrack.id)
          : false;
        const shouldStopPlayback = currentTrackInPlaylist && !currentTrackInLibrary;

        if (shouldStopPlayback) {
          cleanupAudioResources(get());
        }

        set((state) => ({
          playlistTracks: [],
          shuffleHistoryIds:
            state.playbackContext === 'playlist' && state.currentTrack
              ? [state.currentTrack.id]
              : [],
          currentTrack: shouldStopPlayback ? null : state.currentTrack,
          lastTrack:
            shouldStopPlayback ||
            state.playlistTracks.some((track) => track.id === state.lastTrack?.id)
              ? null
              : state.lastTrack,
          isPlaying: shouldStopPlayback ? false : state.isPlaying,
          seek: shouldStopPlayback ? 0 : state.seek,
          duration: shouldStopPlayback ? 0 : state.duration,
          analyzer: shouldStopPlayback ? null : state.analyzer,
          howl: shouldStopPlayback ? null : state.howl,
          mediaSource: shouldStopPlayback ? null : state.mediaSource,
          gainNode: shouldStopPlayback ? null : state.gainNode,
          compressor: shouldStopPlayback ? null : state.compressor,
          eqInput: shouldStopPlayback ? null : state.eqInput,
          eqOutput: shouldStopPlayback ? null : state.eqOutput,
          eqFilters: shouldStopPlayback ? [] : state.eqFilters,
          objectUrl: shouldStopPlayback ? null : state.objectUrl,
          connectedMediaNode: shouldStopPlayback ? null : state.connectedMediaNode,
          audioCleanup: shouldStopPlayback ? null : state.audioCleanup,
          audioWatchdogId: shouldStopPlayback ? null : state.audioWatchdogId,
        }));
      },

      addToPlaylist: (track) => {
        set((state) => {
          if (state.playlistTracks.some((playlistTrack) => playlistTrack.id === track.id)) {
            return state;
          }

          const playlistTracks = [...state.playlistTracks, track];
          return {
            playlistTracks,
            playbackIndex:
              state.playbackContext === 'playlist' && state.currentTrack
                ? playlistTracks.findIndex((item) => item.id === state.currentTrack?.id)
                : state.playbackIndex,
          };
        });
      },

      addTrackNext: (track) => {
        set((state) => {
          if (state.playlistTracks.some((playlistTrack) => playlistTrack.id === track.id)) {
            return state;
          }

          const insertionIndex =
            state.playbackContext === 'playlist' && state.playbackIndex !== null
              ? state.playbackIndex + 1
              : state.playlistTracks.length;

          const nextTracks = [...state.playlistTracks];
          nextTracks.splice(Math.min(insertionIndex, nextTracks.length), 0, track);
          return {
            playlistTracks: nextTracks,
            playbackIndex:
              state.playbackContext === 'playlist' && state.currentTrack
                ? nextTracks.findIndex((item) => item.id === state.currentTrack?.id)
                : state.playbackIndex,
          };
        });
      },

      removeFromPlaylist: (trackId) => {
        set((state) => {
          const removedIndex = state.playlistTracks.findIndex((track) => track.id === trackId);
          if (removedIndex < 0) return state;

          const playbackIndex =
            state.playbackContext === 'playlist' &&
            state.playbackIndex !== null &&
            removedIndex < state.playbackIndex
              ? state.playbackIndex - 1
              : state.playbackIndex;
          const playlistTracks = state.playlistTracks.filter((track) => track.id !== trackId);

          return {
            playlistTracks,
            playbackIndex,
            shuffleHistoryIds: state.shuffleHistoryIds.filter(
              (historyId) => historyId !== trackId || historyId === state.currentTrack?.id
            ),
          };
        });
      },

      movePlaylistTrack: (draggedTrackId, targetTrackId) => {
        set((state) => {
          const fromIndex = state.playlistTracks.findIndex((track) => track.id === draggedTrackId);
          const toIndex = state.playlistTracks.findIndex((track) => track.id === targetTrackId);

          if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
            return state;
          }

          const playlistTracks = moveArrayItem(state.playlistTracks, fromIndex, toIndex);
          return {
            playlistTracks,
            playbackIndex:
              state.playbackContext === 'playlist' && state.currentTrack
                ? playlistTracks.findIndex((item) => item.id === state.currentTrack?.id)
                : state.playbackIndex,
          };
        });
      },

      movePlaylistTrackToEnd: (draggedTrackId) => {
        set((state) => {
          const fromIndex = state.playlistTracks.findIndex((track) => track.id === draggedTrackId);

          if (fromIndex < 0 || fromIndex === state.playlistTracks.length - 1) {
            return state;
          }

          const [movedTrack] = state.playlistTracks.slice(fromIndex, fromIndex + 1);
          const nextTracks = state.playlistTracks.filter((track) => track.id !== draggedTrackId);

          return {
            playlistTracks: [...nextTracks, movedTrack],
            playbackIndex:
              state.playbackContext === 'playlist' && state.currentTrack
                ? [...nextTracks, movedTrack].findIndex(
                    (item) => item.id === state.currentTrack?.id
                  )
                : state.playbackIndex,
          };
        });
      },

      isTrackFavorite: (trackId) => get().favoriteTrackIds.includes(trackId),

      toggleTrackFavorite: (trackId) => {
        set((state) => {
          const isFavorite = state.favoriteTrackIds.includes(trackId);

          return {
            favoriteTrackIds: isFavorite
              ? state.favoriteTrackIds.filter((id) => id !== trackId)
              : [...state.favoriteTrackIds, trackId],
          };
        });
      },

      clearFavorites: () => {
        set({ favoriteTrackIds: [] });
      },

      createAlbum: (album) => {
        const createdAlbum = { ...album, id: crypto.randomUUID(), createdAt: Date.now() };
        set((state) => ({ albums: [...state.albums, createdAlbum] }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'album', value: createdAlbum })
        );
      },

      updateAlbum: (albumId, album) => {
        const currentAlbum = get().albums.find((item) => item.id === albumId);
        if (!currentAlbum) return;
        const updatedAlbum = { ...currentAlbum, ...album };
        set((state) => ({
          albums: state.albums.map((item) => (item.id === albumId ? updatedAlbum : item)),
        }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'album', value: updatedAlbum })
        );
      },

      deleteAlbum: (albumId) => {
        if (!get().albums.some((album) => album.id === albumId)) return;
        set((state) => ({ albums: state.albums.filter((album) => album.id !== albumId) }));
        persistLibraryDatabaseWrite(() => libraryDatabase.deleteCollection('album', albumId));
      },

      createPlaylist: (playlist) => {
        const now = Date.now();
        const createdPlaylist = {
          ...playlist,
          trackIds: normalizeTrackIds(playlist.trackIds),
          id: crypto.randomUUID(),
          createdAt: now,
          updatedAt: now,
        };
        set((state) => ({ playlists: [...state.playlists, createdPlaylist] }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: createdPlaylist })
        );
      },

      updatePlaylist: (playlistId, playlist) => {
        const currentPlaylist = get().playlists.find((item) => item.id === playlistId);
        if (!currentPlaylist) return;
        const updatedPlaylist = {
          ...currentPlaylist,
          ...playlist,
          ...(playlist.trackIds ? { trackIds: normalizeTrackIds(playlist.trackIds) } : {}),
          updatedAt: Date.now(),
        };
        set((state) => ({
          playlists: state.playlists.map((item) =>
            item.id === playlistId ? updatedPlaylist : item
          ),
        }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: updatedPlaylist })
        );
      },

      deletePlaylist: (playlistId) => {
        if (!get().playlists.some((playlist) => playlist.id === playlistId)) return;
        set((state) => ({
          playlists: state.playlists.filter((playlist) => playlist.id !== playlistId),
        }));
        persistLibraryDatabaseWrite(() => libraryDatabase.deleteCollection('playlist', playlistId));
      },

      restorePlaylist: (playlist) => {
        if (get().playlists.some((item) => item.id === playlist.id)) return;
        const restoredPlaylist = normalizePlaylist(playlist);
        set((state) => ({ playlists: [...state.playlists, restoredPlaylist] }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: restoredPlaylist })
        );
      },

      duplicatePlaylist: (playlistId) => {
        const state = get();
        const playlist = state.playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const now = Date.now();
        const baseName = `${playlist.name} (copia)`;
        const existingNames = new Set(state.playlists.map((item) => item.name));
        let name = baseName;
        let copyNumber = 2;
        while (existingNames.has(name)) {
          name = `${baseName} ${copyNumber}`;
          copyNumber += 1;
        }
        const duplicate = {
          ...playlist,
          id: crypto.randomUUID(),
          name,
          createdAt: now,
          updatedAt: now,
          trackIds: [...playlist.trackIds],
        };
        set((currentState) => ({ playlists: [...currentState.playlists, duplicate] }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: duplicate })
        );
      },

      loadPlaylist: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return Promise.resolve();

        return applyResolvedTracks(
          resolveTracksByIds(playlist.trackIds, [...libraryTracks, ...playlistTracks]),
          (tracks) => {
            const latestPlaylist = get().playlists.find((item) => item.id === playlistId);
            if (!latestPlaylist || latestPlaylist.updatedAt !== playlist.updatedAt) return;
            const currentTrack = get().currentTrack;
            set({
              playlistTracks: tracks,
              playbackContext: 'playlist',
              playbackIndex: currentTrack
                ? tracks.findIndex((track) => track.id === currentTrack.id)
                : null,
              shuffleHistoryIds: [],
            });
          }
        );
      },

      appendPlaylistToQueue: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks, currentTrack } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return Promise.resolve();

        return applyResolvedTracks(
          resolveTracksByIds(playlist.trackIds, [
            ...libraryTracks,
            ...playlistTracks,
            ...(currentTrack ? [currentTrack] : []),
          ]),
          (playlistTracksToAdd) => {
            const state = get();
            const latestPlaylist = state.playlists.find((item) => item.id === playlistId);
            if (!latestPlaylist || latestPlaylist.updatedAt !== playlist.updatedAt) return;
            const currentTrack = state.currentTrack;
            const existingIds = new Set(state.playlistTracks.map((track) => track.id));
            const currentTrackNeedsQueue =
              state.playbackContext === 'library' &&
              currentTrack !== null &&
              !existingIds.has(currentTrack.id);
            const queueTracks =
              currentTrackNeedsQueue && currentTrack
                ? [currentTrack, ...state.playlistTracks]
                : state.playlistTracks;
            const queueIds = new Set(queueTracks.map((track) => track.id));
            const tracksToAppend = playlistTracksToAdd.filter((track) => !queueIds.has(track.id));

            if (tracksToAppend.length === 0 && !currentTrackNeedsQueue) return;

            set({
              playlistTracks: [...queueTracks, ...tracksToAppend],
              playbackContext: currentTrackNeedsQueue ? 'playlist' : state.playbackContext,
              playbackIndex: currentTrackNeedsQueue ? 0 : state.playbackIndex,
              shuffleHistoryIds: currentTrackNeedsQueue
                ? state.currentTrack
                  ? [state.currentTrack.id]
                  : []
                : state.shuffleHistoryIds,
            });
          }
        );
      },

      addPlaylistNext: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks, currentTrack } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist || !currentTrack) return Promise.resolve();

        return applyResolvedTracks(
          resolveTracksByIds(playlist.trackIds, [
            ...libraryTracks,
            ...playlistTracks,
            currentTrack,
          ]),
          (playlistTracksToAdd) => {
            const state = get();
            const latestPlaylist = state.playlists.find((item) => item.id === playlistId);
            if (
              !latestPlaylist ||
              latestPlaylist.updatedAt !== playlist.updatedAt ||
              !state.currentTrack
            ) {
              return;
            }
            const currentIndex = state.playlistTracks.findIndex(
              (track) => track.id === state.currentTrack?.id
            );
            const needsAnchor = currentIndex < 0;
            const queueTracks = needsAnchor
              ? [state.currentTrack, ...state.playlistTracks]
              : state.playlistTracks;
            const anchorIndex = needsAnchor ? 0 : currentIndex;
            const queueIds = new Set(queueTracks.map((track) => track.id));
            const tracksToInsert = playlistTracksToAdd.filter((track) => !queueIds.has(track.id));

            if (tracksToInsert.length === 0 && !needsAnchor) return;

            const nextTracks = [...queueTracks];
            nextTracks.splice(anchorIndex + 1, 0, ...tracksToInsert);
            const nextPlaybackContext =
              state.playbackContext === 'library' || needsAnchor
                ? 'playlist'
                : state.playbackContext;
            set({
              playlistTracks: nextTracks,
              playbackContext: nextPlaybackContext,
              playbackIndex:
                nextPlaybackContext === 'playlist'
                  ? nextTracks.findIndex((track) => track.id === state.currentTrack?.id)
                  : state.playbackIndex,
              shuffleHistoryIds: needsAnchor ? [state.currentTrack.id] : state.shuffleHistoryIds,
            });
          }
        );
      },

      removeUnavailableFromPlaylist: (playlistId) => {
        const { playlists, libraryTracks, libraryTrackIds, playlistTracks } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const availableIds = new Set([
          ...libraryTrackIds,
          ...libraryTracks.map((track) => track.id),
          ...playlistTracks.map((track) => track.id),
        ]);
        const trackIds = playlist.trackIds.filter((trackId) => availableIds.has(trackId));
        if (trackIds.length === playlist.trackIds.length) return;

        const updatedPlaylist = { ...playlist, trackIds, updatedAt: Date.now() };
        set((state) => ({
          playlists: state.playlists.map((item) =>
            item.id === playlistId ? updatedPlaylist : item
          ),
        }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: updatedPlaylist })
        );
      },

      movePlaylistCollectionTrack: (playlistId, trackId, direction) => {
        const playlist = get().playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const index = playlist.trackIds.indexOf(trackId);
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (index < 0 || targetIndex < 0 || targetIndex >= playlist.trackIds.length) return;

        const trackIds = [...playlist.trackIds];
        [trackIds[index], trackIds[targetIndex]] = [trackIds[targetIndex], trackIds[index]];
        const updatedPlaylist = { ...playlist, trackIds, updatedAt: Date.now() };
        set((state) => ({
          playlists: state.playlists.map((item) =>
            item.id === playlistId ? updatedPlaylist : item
          ),
        }));
        persistLibraryDatabaseWrite(() =>
          libraryDatabase.putCollection({ type: 'playlist', value: updatedPlaylist })
        );
      },

      clearUpcomingTracks: () => {
        set((state) => {
          if (state.playbackContext !== 'playlist' || state.playbackIndex === null) {
            return state;
          }

          const currentIndex = state.playlistTracks.findIndex(
            (track) => track.id === state.currentTrack?.id
          );
          if (currentIndex < 0 || currentIndex >= state.playlistTracks.length - 1) {
            return state;
          }

          return {
            playlistTracks: state.playlistTracks.slice(0, currentIndex + 1),
            playbackIndex: currentIndex,
          };
        });
      },

      setEqPreset: (preset) => {
        const nextBands = getEqPreset(preset).map((band, index) => ({
          ...DEFAULT_EQ_BANDS[index],
          ...band,
        }));

        set({ eqPreset: preset, eqBands: nextBands });

        const { eqFilters, eqEnabled } = get();
        applyEqBandsToFilters(eqFilters, nextBands, eqEnabled);
      },

      updateEqBand: (bandIndex, gain) => {
        set((state) => {
          const nextBands = state.eqBands.map((band, index) => {
            if (index !== bandIndex) return band;
            return {
              ...band,
              gain,
            };
          });

          return { eqBands: nextBands, eqPreset: 'custom' };
        });

        const { eqFilters, eqEnabled, eqBands } = get();
        applyEqBandsToFilters(eqFilters, eqBands, eqEnabled);
      },

      setEqEnabled: (enabled) => {
        const { eqFilters, eqBands } = get();
        set({ eqEnabled: enabled });
        applyEqBandsToFilters(eqFilters, eqBands, enabled);
      },

      resetEq: () => {
        const nextBands = getEqPreset(DEFAULT_EQ_PRESET);
        set({ eqBands: nextBands, eqPreset: DEFAULT_EQ_PRESET, eqEnabled: true });
        const { eqFilters } = get();
        applyEqBandsToFilters(eqFilters, nextBands, true);
      },
    }),
    {
      name: 'musie-pwa-storage',
      storage: playerStorage,
      version: PERSISTED_STATE_VERSION,
      migrate: migratePersistedPlayerState,
      merge: mergePersistedPlayerState,
      partialize: createPersistedPlayerState,
    }
  )
);
