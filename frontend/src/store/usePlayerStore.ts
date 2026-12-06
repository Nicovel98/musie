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
  PERSISTED_STATE_VERSION,
  createPersistedPlayerState,
  migratePersistedPlayerState,
  mergePersistedPlayerState,
  normalizePlaylist,
  normalizeTrackIds,
  playerStorage,
} from './playerPersistence';
import { cleanupAudioResources, createPlaybackActions } from './playerPlayback';

export interface PlayerState {
  libraryTracks: Track[];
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
  playPreviousTrack: () => void;
  playNextTrack: () => void;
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
  loadPlaylist: (playlistId: string) => void;
  appendPlaylistToQueue: (playlistId: string) => void;
  addPlaylistNext: (playlistId: string) => void;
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

export const usePlayerStore = create<PlayerState>()(
  persist<PlayerState, [], [], PersistedPlayerState>(
    (set, get) => ({
      ...createPlaybackActions(set, get),
      libraryTracks: [],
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
        set((state) => ({ libraryTracks: [...state.libraryTracks, ...newTracks] }));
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
      },

      updateTrackMetadata: (trackId, metadata) => {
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
        const { libraryTracks, playlistTracks, currentTrack } = get();
        const currentTrackInLibrary = currentTrack
          ? libraryTracks.some((track) => track.id === currentTrack.id)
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
        const { currentTrack, playlistTracks, libraryTracks } = get();
        const currentTrackInPlaylist = currentTrack
          ? playlistTracks.some((track) => track.id === currentTrack.id)
          : false;
        const currentTrackInLibrary = currentTrack
          ? libraryTracks.some((track) => track.id === currentTrack.id)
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
        set((state) => ({
          albums: [...state.albums, { ...album, id: crypto.randomUUID(), createdAt: Date.now() }],
        }));
      },

      updateAlbum: (albumId, album) => {
        set((state) => ({
          albums: state.albums.map((item) => (item.id === albumId ? { ...item, ...album } : item)),
        }));
      },

      deleteAlbum: (albumId) => {
        set((state) => ({ albums: state.albums.filter((album) => album.id !== albumId) }));
      },

      createPlaylist: (playlist) => {
        const now = Date.now();
        set((state) => ({
          playlists: [
            ...state.playlists,
            {
              ...playlist,
              trackIds: normalizeTrackIds(playlist.trackIds),
              id: crypto.randomUUID(),
              createdAt: now,
              updatedAt: now,
            },
          ],
        }));
      },

      updatePlaylist: (playlistId, playlist) => {
        set((state) => ({
          playlists: state.playlists.map((item) =>
            item.id === playlistId
              ? {
                  ...item,
                  ...playlist,
                  ...(playlist.trackIds ? { trackIds: normalizeTrackIds(playlist.trackIds) } : {}),
                  updatedAt: Date.now(),
                }
              : item
          ),
        }));
      },

      deletePlaylist: (playlistId) => {
        set((state) => ({
          playlists: state.playlists.filter((playlist) => playlist.id !== playlistId),
        }));
      },

      restorePlaylist: (playlist) => {
        set((state) => {
          if (state.playlists.some((item) => item.id === playlist.id)) return state;
          return { playlists: [...state.playlists, normalizePlaylist(playlist)] };
        });
      },

      duplicatePlaylist: (playlistId) => {
        set((state) => {
          const playlist = state.playlists.find((item) => item.id === playlistId);
          if (!playlist) return state;

          const now = Date.now();
          const baseName = `${playlist.name} (copia)`;
          const existingNames = new Set(state.playlists.map((item) => item.name));
          let name = baseName;
          let copyNumber = 2;
          while (existingNames.has(name)) {
            name = `${baseName} ${copyNumber}`;
            copyNumber += 1;
          }

          return {
            playlists: [
              ...state.playlists,
              {
                ...playlist,
                id: crypto.randomUUID(),
                name,
                createdAt: now,
                updatedAt: now,
                trackIds: [...playlist.trackIds],
              },
            ],
          };
        });
      },

      loadPlaylist: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const availableTracks = new Map(
          [...libraryTracks, ...playlistTracks].map((track) => [track.id, track])
        );
        const tracks = playlist.trackIds
          .map((trackId) => availableTracks.get(trackId))
          .filter((track): track is Track => Boolean(track));

        set({
          playlistTracks: tracks,
          playbackContext: 'playlist',
          playbackIndex: get().currentTrack
            ? tracks.findIndex((track) => track.id === get().currentTrack?.id)
            : null,
          shuffleHistoryIds: [],
        });
      },

      appendPlaylistToQueue: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks, currentTrack, playbackContext } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const availableTracks = new Map(
          [...libraryTracks, ...playlistTracks].map((track) => [track.id, track])
        );
        const existingIds = new Set(playlistTracks.map((track) => track.id));
        const currentTrackNeedsQueue =
          playbackContext === 'library' &&
          currentTrack !== null &&
          !existingIds.has(currentTrack.id);
        const queueTracks = currentTrackNeedsQueue
          ? [currentTrack, ...playlistTracks]
          : playlistTracks;
        const queueIds = new Set(queueTracks.map((track) => track.id));
        const tracksToAppend = playlist.trackIds
          .map((trackId) => availableTracks.get(trackId))
          .filter((track): track is Track => Boolean(track))
          .filter((track) => !queueIds.has(track.id));

        if (tracksToAppend.length === 0 && !currentTrackNeedsQueue) return;

        set({
          playlistTracks: [...queueTracks, ...tracksToAppend],
          playbackContext: currentTrackNeedsQueue ? 'playlist' : playbackContext,
          playbackIndex: currentTrackNeedsQueue ? 0 : get().playbackIndex,
          shuffleHistoryIds: currentTrackNeedsQueue
            ? currentTrack
              ? [currentTrack.id]
              : []
            : get().shuffleHistoryIds,
        });
      },

      addPlaylistNext: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks, currentTrack, playbackContext } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist || !currentTrack) return;

        const availableTracks = new Map(
          [...libraryTracks, ...playlistTracks].map((track) => [track.id, track])
        );
        const currentIndex = playlistTracks.findIndex((track) => track.id === currentTrack.id);
        const needsAnchor = currentIndex < 0;
        const queueTracks = needsAnchor ? [currentTrack, ...playlistTracks] : playlistTracks;
        const anchorIndex = needsAnchor ? 0 : currentIndex;
        const queueIds = new Set(queueTracks.map((track) => track.id));
        const tracksToInsert = playlist.trackIds
          .map((trackId) => availableTracks.get(trackId))
          .filter((track): track is Track => Boolean(track))
          .filter((track) => !queueIds.has(track.id));

        if (tracksToInsert.length === 0 && !needsAnchor) return;

        const nextTracks = [...queueTracks];
        nextTracks.splice(anchorIndex + 1, 0, ...tracksToInsert);
        const nextPlaybackContext =
          playbackContext === 'library' || needsAnchor ? 'playlist' : playbackContext;
        set({
          playlistTracks: nextTracks,
          playbackContext: nextPlaybackContext,
          playbackIndex:
            nextPlaybackContext === 'playlist'
              ? nextTracks.findIndex((track) => track.id === currentTrack.id)
              : get().playbackIndex,
          shuffleHistoryIds: needsAnchor ? [currentTrack.id] : get().shuffleHistoryIds,
        });
      },

      removeUnavailableFromPlaylist: (playlistId) => {
        const { playlists, libraryTracks, playlistTracks } = get();
        const playlist = playlists.find((item) => item.id === playlistId);
        if (!playlist) return;

        const availableIds = new Set(
          [...libraryTracks, ...playlistTracks].map((track) => track.id)
        );
        const trackIds = playlist.trackIds.filter((trackId) => availableIds.has(trackId));
        if (trackIds.length === playlist.trackIds.length) return;

        set((state) => ({
          playlists: state.playlists.map((item) =>
            item.id === playlistId ? { ...item, trackIds, updatedAt: Date.now() } : item
          ),
        }));
      },

      movePlaylistCollectionTrack: (playlistId, trackId, direction) => {
        set((state) => {
          const playlist = state.playlists.find((item) => item.id === playlistId);
          if (!playlist) return state;

          const index = playlist.trackIds.indexOf(trackId);
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (index < 0 || targetIndex < 0 || targetIndex >= playlist.trackIds.length) {
            return state;
          }

          const trackIds = [...playlist.trackIds];
          [trackIds[index], trackIds[targetIndex]] = [trackIds[targetIndex], trackIds[index]];

          return {
            playlists: state.playlists.map((item) =>
              item.id === playlistId ? { ...item, trackIds, updatedAt: Date.now() } : item
            ),
          };
        });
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
