import { get, set, del } from 'idb-keyval';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import heroThumbnail from '../assets/hero.png';
import type { AlbumCollection } from '../types/album';
import type { PlaylistCollection } from '../types/playlist';
import type { Track } from '../types/track';
import { reportClientError, type ErrorContext } from '../services/errorReporter';
import { libraryDatabase } from './libraryDatabase';
import { DEFAULT_EQ_BANDS, DEFAULT_EQ_PRESET, type EqBand, type EqPresetName } from './eq';
import { optimizeCoverUrl } from './trackMetadata';

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackContext = 'library' | 'playlist';

type PersistedTrack = Omit<Track, 'fileData'>;

export interface PersistedPlayerState {
  libraryTracks: PersistedTrack[];
  libraryTrackIds?: string[];
  libraryCatalogCompacted?: boolean;
  playlistTracks: PersistedTrack[];
  audioFiles: Record<string, Blob>;
  favoriteTrackIds: string[];
  volume: number;
  currentTrack: PersistedTrack | null;
  playbackIndex: number | null;
  seek: number;
  lastTrack: PersistedTrack | null;
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  shuffleHistoryIds: string[];
  repeatMode: RepeatMode;
  playbackContext: PlaybackContext;
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
}

interface PersistablePlayerState {
  libraryTracks: Track[];
  libraryTrackIds: string[];
  playlistTracks: Track[];
  favoriteTrackIds: string[];
  volume: number;
  currentTrack: Track | null;
  playbackIndex: number | null;
  seek: number;
  isPlaying: boolean;
  lastTrack: Track | null;
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  shuffleHistoryIds: string[];
  repeatMode: RepeatMode;
  playbackContext: PlaybackContext;
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
}

const MAX_PERSISTED_COVER_LENGTH = 350 * 1024;
export const MAX_CACHED_LIBRARY_TRACKS = 100;
export const PERSISTED_STATE_VERSION = 10;
let pendingStorageWrite = Promise.resolve();
let storageWriteActive = false;
let lastQueuedPersistedState: PersistedPlayerState | null = null;
let isCatalogSnapshotCompacted = false;

export const markLibraryCatalogCompacted = () => {
  isCatalogSnapshotCompacted = true;
  cachedPersistedInputs = null;
  cachedPersistedState = null;
};

export const markLibraryCatalogUncompacted = () => {
  isCatalogSnapshotCompacted = false;
  cachedPersistedInputs = null;
  cachedPersistedState = null;
};

const reportPersistenceError = (context: ErrorContext, error: unknown) => {
  reportClientError('persistence', context, error);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('musie-storage-error'));
  }
};

const areTrackIdSequencesEqual = (left: string[], right: string[]) =>
  left.length === right.length && left.every((trackId, index) => trackId === right[index]);

const migrateStoredLibrary = async (persistedState: unknown) => {
  const state = migratePersistedPlayerState(persistedState);
  const collections = [
    ...state.albums.map((value) => ({ type: 'album' as const, value })),
    ...state.playlists.map((value) => ({ type: 'playlist' as const, value })),
  ];

  return libraryDatabase.migrateLegacyData({
    tracks: state.libraryTracks,
    audioFiles: state.audioFiles,
    collections,
  });
};

const isQuotaError = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return true;
  return error instanceof Error && /quota|storage|space/i.test(error.message);
};

const optimizePersistedCovers = async (value: StorageValue<PersistedPlayerState>) => {
  const state = value.state;
  const tracks = [...state.libraryTracks, ...state.playlistTracks];
  const covers = new Map<string, string>();

  for (const track of tracks) {
    if (
      !track.coverUrl.startsWith('data:image/') ||
      track.coverUrl.length <= MAX_PERSISTED_COVER_LENGTH
    ) {
      continue;
    }

    covers.set(track.id, await optimizeCoverUrl(track.coverUrl));
  }

  const updateTracks = (items: PersistedTrack[]) =>
    items.map((track) => {
      const optimizedCover = covers.get(track.id);
      if (!optimizedCover || optimizedCover.length < track.coverUrl.length) {
        return optimizedCover ? { ...track, coverUrl: optimizedCover } : track;
      }

      return { ...track, coverUrl: heroThumbnail };
    });

  return {
    ...value,
    state: {
      ...state,
      libraryTracks: updateTracks(state.libraryTracks),
      playlistTracks: updateTracks(state.playlistTracks),
      lastTrack: state.lastTrack ? updateTracks([state.lastTrack])[0] : state.lastTrack,
    },
  };
};

const persistWithRecovery = async (name: string, value: StorageValue<PersistedPlayerState>) => {
  try {
    await set(name, value);
  } catch (error) {
    if (!isQuotaError(error)) throw error;

    const recoveredValue = await optimizePersistedCovers(value);
    await set(name, recoveredValue);
  }
};

export const playerStorage: PersistStorage<PersistedPlayerState> = {
  getItem: async (name) => {
    await pendingStorageWrite;
    const storedValue = (await get<StorageValue<PersistedPlayerState>>(name)) || null;
    if (!storedValue) return null;

    if (storedValue.state.libraryCatalogCompacted) {
      isCatalogSnapshotCompacted = true;
      if (!libraryDatabase.isSupported()) {
        reportPersistenceError(
          'library-migration',
          new Error('IndexedDB is unavailable for the compacted library catalog.')
        );
        return storedValue;
      }

      try {
        const persistedIds = normalizeTrackIds(storedValue.state.libraryTrackIds);
        const databaseIds = await libraryDatabase.getTrackIds();
        if (
          !Array.isArray(storedValue.state.libraryTrackIds) ||
          !areTrackIdSequencesEqual(persistedIds, databaseIds)
        ) {
          reportPersistenceError(
            'library-migration',
            new Error('The compacted library catalog does not match its IndexedDB ID index.')
          );
        }
      } catch (error) {
        reportPersistenceError('library-migration', error);
      }
      return storedValue;
    }

    if (!libraryDatabase.isSupported()) return storedValue;

    try {
      const migration = await migrateStoredLibrary(storedValue.state);
      if (migration.missingAudioTrackIds.length > 0) {
        reportPersistenceError(
          'library-migration',
          new Error('Local audio data is missing after library migration.')
        );
        return storedValue;
      }

      const libraryTrackIds = await libraryDatabase.getTrackIds();
      if (libraryTrackIds.length !== migration.trackCount) {
        throw new Error('The migrated library ID index failed verification.');
      }
      const firstPage = await libraryDatabase.getTrackPage({
        limit: Math.min(MAX_CACHED_LIBRARY_TRACKS, Math.max(1, libraryTrackIds.length)),
        sort: 'recent',
      });
      const normalizedState = migratePersistedPlayerState(storedValue.state);
      const compactedValue: StorageValue<PersistedPlayerState> = {
        ...storedValue,
        version: PERSISTED_STATE_VERSION,
        state: {
          ...normalizedState,
          libraryTracks: firstPage.tracks,
          libraryTrackIds,
          libraryCatalogCompacted: true,
          audioFiles: {},
        },
      };

      if (Object.keys(normalizedState.audioFiles).length > 0) {
        await libraryDatabase.markLegacyAudioCompacted();
      }
      await set(name, compactedValue);
      markLibraryCatalogCompacted();
      return compactedValue;
    } catch (error) {
      reportPersistenceError('library-migration', error);
    }

    return storedValue;
  },
  setItem: async (name, value) => {
    if (value.state === lastQueuedPersistedState) return;

    lastQueuedPersistedState = value.state;
    const write = storageWriteActive
      ? pendingStorageWrite.catch(() => undefined).then(() => persistWithRecovery(name, value))
      : persistWithRecovery(name, value);
    storageWriteActive = true;
    pendingStorageWrite = write.then(
      () => {
        storageWriteActive = false;
      },
      (error) => {
        storageWriteActive = false;
        if (lastQueuedPersistedState === value.state) {
          lastQueuedPersistedState = null;
        }
        reportClientError('persistence', 'player-state-persist', error);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('musie-storage-error'));
        }
      }
    );
    return pendingStorageWrite;
  },
  removeItem: async (name) => {
    lastQueuedPersistedState = null;
    await del(name);
  },
};

const stripTrackFile = (track: Track): PersistedTrack => {
  const persistedTrack = { ...track };
  delete persistedTrack.fileData;
  return persistedTrack;
};

const collectAudioFiles = (tracks: Track[], audioFiles: Record<string, Blob>) => {
  tracks.forEach((track) => {
    if (track.fileData) audioFiles[track.id] = track.fileData;
  });
};

const restoreTrackFiles = (tracks: Track[], audioFiles: Record<string, Blob>) =>
  tracks.map((track) => {
    const fileData = track.fileData ?? audioFiles[track.id];
    return fileData ? { ...track, fileData } : track;
  });

const normalizeRepeatMode = (value: unknown): RepeatMode =>
  value === 'all' || value === 'one' ? value : 'off';

const normalizeTrack = (track: Track): Track => ({
  ...track,
  addedAt: track.addedAt ?? 0,
  source: track.source ?? (track.audioUrl ? 'remote' : 'local'),
});

export const normalizeTrackIds = (trackIds: unknown): string[] => {
  if (!Array.isArray(trackIds)) return [];

  return [...new Set(trackIds.filter((trackId): trackId is string => typeof trackId === 'string'))];
};

export const normalizePlaylist = (playlist: PlaylistCollection): PlaylistCollection => ({
  ...playlist,
  description: playlist.description ?? '',
  coverUrl: playlist.coverUrl ?? '',
  trackIds: normalizeTrackIds(playlist.trackIds),
  createdAt: playlist.createdAt ?? Date.now(),
  updatedAt: playlist.updatedAt ?? playlist.createdAt ?? Date.now(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizePersistedTrackArray = (value: unknown): Track[] => {
  if (!Array.isArray(value)) return [];

  return value
    .filter(isRecord)
    .map((track) => {
      if (
        typeof track.id !== 'string' ||
        typeof track.title !== 'string' ||
        typeof track.artist !== 'string' ||
        typeof track.coverUrl !== 'string'
      ) {
        return null;
      }

      return normalizeTrack({
        ...track,
        audioUrl: typeof track.audioUrl === 'string' ? track.audioUrl : '',
      } as Track);
    })
    .filter((track): track is Track => track !== null);
};

const normalizePersistedAudioFiles = (value: unknown): Record<string, Blob> => {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, Blob] => entry[1] instanceof Blob)
  );
};

const normalizePersistedAlbumArray = (value: unknown): AlbumCollection[] => {
  if (!Array.isArray(value)) return [];

  return value
    .filter(isRecord)
    .map((album) => {
      if (
        typeof album.id !== 'string' ||
        typeof album.name !== 'string' ||
        typeof album.artist !== 'string'
      ) {
        return null;
      }

      return {
        id: album.id,
        name: album.name,
        artist: album.artist,
        coverUrl: typeof album.coverUrl === 'string' ? album.coverUrl : '',
        trackIds: normalizeTrackIds(album.trackIds),
        createdAt:
          typeof album.createdAt === 'number' && Number.isFinite(album.createdAt)
            ? album.createdAt
            : Date.now(),
      };
    })
    .filter((album): album is AlbumCollection => album !== null);
};

const normalizePersistedPlaylistArray = (value: unknown): PlaylistCollection[] => {
  if (!Array.isArray(value)) return [];

  return value
    .filter(isRecord)
    .map((playlist) => {
      if (typeof playlist.id !== 'string' || typeof playlist.name !== 'string') return null;

      return normalizePlaylist({
        id: playlist.id,
        name: playlist.name,
        description: typeof playlist.description === 'string' ? playlist.description : '',
        coverUrl: typeof playlist.coverUrl === 'string' ? playlist.coverUrl : '',
        trackIds: normalizeTrackIds(playlist.trackIds),
        createdAt:
          typeof playlist.createdAt === 'number' && Number.isFinite(playlist.createdAt)
            ? playlist.createdAt
            : Date.now(),
        updatedAt:
          typeof playlist.updatedAt === 'number' && Number.isFinite(playlist.updatedAt)
            ? playlist.updatedAt
            : Date.now(),
      });
    })
    .filter((playlist): playlist is PlaylistCollection => playlist !== null);
};

const normalizePersistedEqBands = (value: unknown): EqBand[] => {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_EQ_BANDS;

  return DEFAULT_EQ_BANDS.map((defaultBand, index) => {
    const band = value[index];
    if (!isRecord(band) || typeof band.gain !== 'number' || !Number.isFinite(band.gain)) {
      return { ...defaultBand };
    }

    return {
      ...defaultBand,
      gain: Math.min(defaultBand.maxGain, Math.max(defaultBand.minGain, band.gain)),
    };
  });
};

const normalizePersistedEqPreset = (value: unknown): EqPresetName =>
  typeof value === 'string' &&
  ['flat', 'bass', 'vocal', 'rock', 'classical', 'treble', 'custom'].includes(value)
    ? (value as EqPresetName)
    : DEFAULT_EQ_PRESET;

let cachedPersistedState: PersistedPlayerState | null = null;
let cachedPersistedInputs: {
  libraryTracks: Track[];
  libraryTrackIds: string[];
  playlistTracks: Track[];
  favoriteTrackIds: string[];
  volume: number;
  currentTrack: Track | null;
  playbackIndex: number | null;
  seekCheckpoint: number;
  lastTrack: Track | null;
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  shuffleHistoryIds: string[];
  repeatMode: RepeatMode;
  playbackContext: PlaybackContext;
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
  libraryCatalogCompacted: boolean;
} | null = null;

let cachedTrackPayload: {
  libraryTracksInput: Track[];
  playlistTracksInput: Track[];
  currentTrackInput: Track | null;
  lastTrackInput: Track | null;
  libraryTracks: PersistedTrack[];
  playlistTracks: PersistedTrack[];
  audioFiles: Record<string, Blob>;
} | null = null;

const getCachedTrackPayload = (state: PersistablePlayerState) => {
  if (
    cachedTrackPayload?.libraryTracksInput === state.libraryTracks &&
    cachedTrackPayload.playlistTracksInput === state.playlistTracks &&
    cachedTrackPayload.currentTrackInput === state.currentTrack &&
    cachedTrackPayload.lastTrackInput === state.lastTrack
  ) {
    return cachedTrackPayload;
  }

  const audioFiles: Record<string, Blob> = {};
  collectAudioFiles(state.libraryTracks, audioFiles);
  collectAudioFiles(state.playlistTracks, audioFiles);
  if (state.currentTrack) collectAudioFiles([state.currentTrack], audioFiles);
  if (state.lastTrack) collectAudioFiles([state.lastTrack], audioFiles);

  cachedTrackPayload = {
    libraryTracksInput: state.libraryTracks,
    playlistTracksInput: state.playlistTracks,
    currentTrackInput: state.currentTrack,
    lastTrackInput: state.lastTrack,
    libraryTracks: state.libraryTracks.map(stripTrackFile),
    playlistTracks: state.playlistTracks.map(stripTrackFile),
    audioFiles,
  };
  return cachedTrackPayload;
};

const getPersistedAudioFiles = (
  state: PersistablePlayerState,
  fallback: Record<string, Blob>,
  catalogCompacted: boolean
) => {
  if (!libraryDatabase.isSupported()) return fallback;

  const audioFiles: Record<string, Blob> = {};
  const catalogTrackIds = new Set(state.libraryTrackIds);
  if (!catalogCompacted) {
    collectAudioFiles(state.libraryTracks, audioFiles);
  }
  state.playlistTracks.forEach((track) => {
    if (!catalogTrackIds.has(track.id) && track.fileData) audioFiles[track.id] = track.fileData;
  });
  if (state.currentTrack && !catalogTrackIds.has(state.currentTrack.id)) {
    collectAudioFiles([state.currentTrack], audioFiles);
  }
  if (state.lastTrack && !catalogTrackIds.has(state.lastTrack.id)) {
    collectAudioFiles([state.lastTrack], audioFiles);
  }
  return audioFiles;
};

export const createPersistedPlayerState = (state: PersistablePlayerState): PersistedPlayerState => {
  const catalogCompacted = isCatalogSnapshotCompacted;
  const libraryTrackIds =
    state.libraryTrackIds.length === 0 && state.libraryTracks.length > 0
      ? state.libraryTracks.map((track) => track.id)
      : state.libraryTrackIds;
  const previous = cachedPersistedInputs;
  if (
    previous &&
    previous.libraryTracks === state.libraryTracks &&
    previous.libraryTrackIds === state.libraryTrackIds &&
    previous.playlistTracks === state.playlistTracks &&
    previous.favoriteTrackIds === state.favoriteTrackIds &&
    previous.volume === state.volume &&
    previous.currentTrack === state.currentTrack &&
    previous.playbackIndex === state.playbackIndex &&
    previous.seekCheckpoint === (state.isPlaying ? Math.floor(state.seek / 5) : state.seek) &&
    previous.lastTrack === state.lastTrack &&
    previous.eqBands === state.eqBands &&
    previous.eqPreset === state.eqPreset &&
    previous.eqEnabled === state.eqEnabled &&
    previous.shuffleEnabled === state.shuffleEnabled &&
    previous.shuffleHistoryIds === state.shuffleHistoryIds &&
    previous.repeatMode === state.repeatMode &&
    previous.playbackContext === state.playbackContext &&
    previous.albums === state.albums &&
    previous.playlists === state.playlists &&
    previous.libraryCatalogCompacted === catalogCompacted &&
    cachedPersistedState
  ) {
    return cachedPersistedState;
  }

  const trackPayload = getCachedTrackPayload(state);

  cachedPersistedInputs = {
    libraryTracks: state.libraryTracks,
    libraryTrackIds: state.libraryTrackIds,
    playlistTracks: state.playlistTracks,
    favoriteTrackIds: state.favoriteTrackIds,
    volume: state.volume,
    currentTrack: state.currentTrack,
    playbackIndex: state.playbackIndex,
    seekCheckpoint: state.isPlaying ? Math.floor(state.seek / 5) : state.seek,
    lastTrack: state.lastTrack,
    eqBands: state.eqBands,
    eqPreset: state.eqPreset,
    eqEnabled: state.eqEnabled,
    shuffleEnabled: state.shuffleEnabled,
    shuffleHistoryIds: state.shuffleHistoryIds,
    repeatMode: state.repeatMode,
    playbackContext: state.playbackContext,
    albums: state.albums,
    playlists: state.playlists,
    libraryCatalogCompacted: catalogCompacted,
  };
  cachedPersistedState = {
    libraryTracks: catalogCompacted
      ? trackPayload.libraryTracks.slice(-MAX_CACHED_LIBRARY_TRACKS)
      : trackPayload.libraryTracks,
    libraryTrackIds,
    libraryCatalogCompacted: catalogCompacted,
    playlistTracks: trackPayload.playlistTracks,
    audioFiles: getPersistedAudioFiles(state, trackPayload.audioFiles, catalogCompacted),
    favoriteTrackIds: state.favoriteTrackIds,
    volume: state.volume,
    currentTrack: state.currentTrack ? stripTrackFile(state.currentTrack) : null,
    playbackIndex: state.playbackIndex,
    seek: state.seek,
    lastTrack: state.lastTrack ? stripTrackFile(state.lastTrack) : null,
    eqBands: state.eqBands,
    eqPreset: state.eqPreset,
    eqEnabled: state.eqEnabled,
    shuffleEnabled: state.shuffleEnabled,
    shuffleHistoryIds: state.shuffleHistoryIds,
    repeatMode: state.repeatMode,
    playbackContext: state.playbackContext,
    albums: state.albums,
    playlists: state.playlists,
  };

  return cachedPersistedState;
};

export const migratePersistedPlayerState = (persistedState: unknown): PersistedPlayerState => {
  const state = isRecord(persistedState) ? persistedState : {};
  const libraryTracks = normalizePersistedTrackArray(state.libraryTracks ?? state.songs);
  const playlistTracks = normalizePersistedTrackArray(state.playlistTracks ?? state.songs);
  const audioFiles = normalizePersistedAudioFiles(state.audioFiles);
  collectAudioFiles(libraryTracks, audioFiles);
  collectAudioFiles(playlistTracks, audioFiles);
  const currentTrack =
    normalizePersistedTrackArray(state.currentTrack ? [state.currentTrack] : [])[0] ?? null;
  const lastTrack =
    normalizePersistedTrackArray(state.lastTrack ? [state.lastTrack] : [])[0] ?? null;
  if (currentTrack) collectAudioFiles([currentTrack], audioFiles);
  if (lastTrack) collectAudioFiles([lastTrack], audioFiles);
  const persistedLibraryTrackIds = normalizeTrackIds(state.libraryTrackIds);

  return {
    libraryTracks: libraryTracks.map(stripTrackFile),
    libraryTrackIds:
      persistedLibraryTrackIds.length > 0 || libraryTracks.length === 0
        ? persistedLibraryTrackIds
        : libraryTracks.map((track) => track.id),
    libraryCatalogCompacted: state.libraryCatalogCompacted === true,
    playlistTracks: playlistTracks.map(stripTrackFile),
    audioFiles,
    favoriteTrackIds: normalizeTrackIds(state.favoriteTrackIds),
    volume:
      typeof state.volume === 'number' && Number.isFinite(state.volume)
        ? Math.min(1, Math.max(0, state.volume))
        : 0.5,
    currentTrack: currentTrack ? stripTrackFile(currentTrack) : null,
    playbackIndex:
      typeof state.playbackIndex === 'number' && Number.isInteger(state.playbackIndex)
        ? state.playbackIndex
        : null,
    seek:
      typeof state.seek === 'number' && Number.isFinite(state.seek) ? Math.max(0, state.seek) : 0,
    lastTrack: lastTrack ? stripTrackFile(lastTrack) : null,
    eqBands: normalizePersistedEqBands(state.eqBands),
    eqPreset: normalizePersistedEqPreset(state.eqPreset),
    eqEnabled: typeof state.eqEnabled === 'boolean' ? state.eqEnabled : true,
    shuffleEnabled: typeof state.shuffleEnabled === 'boolean' ? state.shuffleEnabled : false,
    shuffleHistoryIds: normalizeTrackIds(state.shuffleHistoryIds),
    repeatMode: normalizeRepeatMode(state.repeatMode),
    playbackContext: state.playbackContext === 'playlist' ? 'playlist' : 'library',
    albums: normalizePersistedAlbumArray(state.albums),
    playlists: normalizePersistedPlaylistArray(state.playlists),
  };
};

export const mergePersistedPlayerState = <T extends object>(
  persistedState: unknown,
  currentState: T
) => {
  const persisted = isRecord(persistedState) ? persistedState : {};
  const audioFiles = normalizePersistedAudioFiles(persisted.audioFiles);
  const libraryTracks = normalizePersistedTrackArray(persisted.libraryTracks);
  const playlistTracks = normalizePersistedTrackArray(persisted.playlistTracks);
  collectAudioFiles(libraryTracks, audioFiles);
  collectAudioFiles(playlistTracks, audioFiles);
  const lastTrack =
    normalizePersistedTrackArray(persisted.lastTrack ? [persisted.lastTrack] : [])[0] ?? null;
  const currentTrack =
    normalizePersistedTrackArray(persisted.currentTrack ? [persisted.currentTrack] : [])[0] ?? null;
  if (lastTrack) collectAudioFiles([lastTrack], audioFiles);
  if (currentTrack) collectAudioFiles([currentTrack], audioFiles);
  const persistedLibraryTrackIds = normalizeTrackIds(persisted.libraryTrackIds);

  return {
    ...currentState,
    libraryTracks: restoreTrackFiles(libraryTracks, audioFiles),
    libraryTrackIds:
      persistedLibraryTrackIds.length > 0 || libraryTracks.length === 0
        ? persistedLibraryTrackIds
        : libraryTracks.map((track) => track.id),
    playlistTracks: restoreTrackFiles(playlistTracks, audioFiles),
    currentTrack: currentTrack ? restoreTrackFiles([currentTrack], audioFiles)[0] : null,
    seek:
      typeof persisted.seek === 'number' && Number.isFinite(persisted.seek)
        ? Math.max(0, persisted.seek)
        : 0,
    lastTrack: lastTrack ? restoreTrackFiles([lastTrack], audioFiles)[0] : null,
    favoriteTrackIds: normalizeTrackIds(persisted.favoriteTrackIds),
    volume:
      typeof persisted.volume === 'number' && Number.isFinite(persisted.volume)
        ? Math.min(1, Math.max(0, persisted.volume))
        : 0.5,
    playbackIndex:
      typeof persisted.playbackIndex === 'number' && Number.isInteger(persisted.playbackIndex)
        ? persisted.playbackIndex
        : null,
    eqBands: normalizePersistedEqBands(persisted.eqBands),
    eqPreset: normalizePersistedEqPreset(persisted.eqPreset),
    eqEnabled: typeof persisted.eqEnabled === 'boolean' ? persisted.eqEnabled : true,
    shuffleEnabled:
      typeof persisted.shuffleEnabled === 'boolean' ? persisted.shuffleEnabled : false,
    shuffleHistoryIds: normalizeTrackIds(persisted.shuffleHistoryIds),
    repeatMode: normalizeRepeatMode(persisted.repeatMode),
    playbackContext: persisted.playbackContext === 'playlist' ? 'playlist' : 'library',
    albums: normalizePersistedAlbumArray(persisted.albums),
    playlists: normalizePersistedPlaylistArray(persisted.playlists),
  };
};
