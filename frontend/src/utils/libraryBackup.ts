import type { AlbumCollection } from '../types/album';
import type { PlaylistCollection } from '../types/playlist';
import type { Track } from '../types/track';
import { DEFAULT_EQ_BANDS, DEFAULT_EQ_PRESET, type EqBand, type EqPresetName } from '../store/eq';

export const LIBRARY_BACKUP_FORMAT = 'musie-library-backup';
export const LIBRARY_BACKUP_VERSION = 1;

export interface LibraryBackup {
  format: typeof LIBRARY_BACKUP_FORMAT;
  version: typeof LIBRARY_BACKUP_VERSION;
  exportedAt: number;
  libraryTracks: Track[];
  playlistTracks: Track[];
  favoriteTrackIds: string[];
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
  volume: number;
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  repeatMode: 'off' | 'all' | 'one';
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizeStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string'))]
    : [];

const normalizeTrack = (value: unknown): Track | null => {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    value.id.length === 0 ||
    typeof value.title !== 'string' ||
    value.title.length === 0 ||
    typeof value.artist !== 'string' ||
    value.artist.length === 0
  ) {
    return null;
  }

  return {
    id: value.id,
    title: value.title,
    artist: value.artist,
    album: typeof value.album === 'string' ? value.album : undefined,
    albumArtist: typeof value.albumArtist === 'string' ? value.albumArtist : undefined,
    genre: typeof value.genre === 'string' ? value.genre : undefined,
    year: typeof value.year === 'number' && Number.isFinite(value.year) ? value.year : undefined,
    coverUrl:
      typeof value.coverUrl === 'string' && !value.coverUrl.startsWith('data:image/')
        ? value.coverUrl
        : '',
    audioUrl: typeof value.audioUrl === 'string' ? value.audioUrl : '',
    durationSeconds:
      typeof value.durationSeconds === 'number' && Number.isFinite(value.durationSeconds)
        ? value.durationSeconds
        : undefined,
    addedAt:
      typeof value.addedAt === 'number' && Number.isFinite(value.addedAt) ? value.addedAt : 0,
    lastPlayedAt:
      typeof value.lastPlayedAt === 'number' && Number.isFinite(value.lastPlayedAt)
        ? value.lastPlayedAt
        : undefined,
    playCount:
      typeof value.playCount === 'number' && Number.isFinite(value.playCount)
        ? value.playCount
        : undefined,
    source:
      value.source === 'local' || value.source === 'remote' || value.source === 'external'
        ? value.source
        : undefined,
  };
};

const normalizeTrackArray = (value: unknown): Track[] =>
  Array.isArray(value)
    ? value.map(normalizeTrack).filter((track): track is Track => track !== null)
    : [];

const normalizeAlbums = (value: unknown): AlbumCollection[] => {
  if (!Array.isArray(value)) return [];

  return value
    .filter(isRecord)
    .map((album) => {
      if (typeof album.id !== 'string' || typeof album.name !== 'string') return null;
      return {
        id: album.id,
        name: album.name,
        artist: typeof album.artist === 'string' ? album.artist : '',
        coverUrl: typeof album.coverUrl === 'string' ? album.coverUrl : '',
        trackIds: normalizeStringArray(album.trackIds),
        createdAt:
          typeof album.createdAt === 'number' && Number.isFinite(album.createdAt)
            ? album.createdAt
            : Date.now(),
      };
    })
    .filter((album): album is AlbumCollection => album !== null);
};

const normalizePlaylists = (value: unknown): PlaylistCollection[] => {
  if (!Array.isArray(value)) return [];

  return value
    .filter(isRecord)
    .map((playlist) => {
      if (typeof playlist.id !== 'string' || typeof playlist.name !== 'string') return null;
      return {
        id: playlist.id,
        name: playlist.name,
        description: typeof playlist.description === 'string' ? playlist.description : '',
        coverUrl: typeof playlist.coverUrl === 'string' ? playlist.coverUrl : '',
        trackIds: normalizeStringArray(playlist.trackIds),
        createdAt:
          typeof playlist.createdAt === 'number' && Number.isFinite(playlist.createdAt)
            ? playlist.createdAt
            : Date.now(),
        updatedAt:
          typeof playlist.updatedAt === 'number' && Number.isFinite(playlist.updatedAt)
            ? playlist.updatedAt
            : Date.now(),
      };
    })
    .filter((playlist): playlist is PlaylistCollection => playlist !== null);
};

const normalizeEqBands = (value: unknown): EqBand[] => {
  if (!Array.isArray(value)) return DEFAULT_EQ_BANDS;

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

const normalizeEqPreset = (value: unknown): EqPresetName =>
  typeof value === 'string' &&
  ['flat', 'bass', 'vocal', 'rock', 'classical', 'treble', 'custom'].includes(value)
    ? (value as EqPresetName)
    : DEFAULT_EQ_PRESET;

export const createLibraryBackup = (state: {
  libraryTracks: Track[];
  playlistTracks: Track[];
  favoriteTrackIds: string[];
  albums: AlbumCollection[];
  playlists: PlaylistCollection[];
  volume: number;
  eqBands: EqBand[];
  eqPreset: EqPresetName;
  eqEnabled: boolean;
  shuffleEnabled: boolean;
  repeatMode: 'off' | 'all' | 'one';
}): LibraryBackup => ({
  format: LIBRARY_BACKUP_FORMAT,
  version: LIBRARY_BACKUP_VERSION,
  exportedAt: Date.now(),
  libraryTracks: state.libraryTracks
    .map(normalizeTrack)
    .filter((track): track is Track => track !== null),
  playlistTracks: state.playlistTracks
    .map(normalizeTrack)
    .filter((track): track is Track => track !== null),
  favoriteTrackIds: normalizeStringArray(state.favoriteTrackIds),
  albums: state.albums,
  playlists: state.playlists,
  volume: Math.min(1, Math.max(0, Number.isFinite(state.volume) ? state.volume : 0.5)),
  eqBands: state.eqBands,
  eqPreset: state.eqPreset,
  eqEnabled: state.eqEnabled,
  shuffleEnabled: state.shuffleEnabled,
  repeatMode: ['off', 'all', 'one'].includes(state.repeatMode) ? state.repeatMode : 'off',
});

export const serializeLibraryBackup = (backup: LibraryBackup) => JSON.stringify(backup, null, 2);

export const parseLibraryBackup = (value: string): LibraryBackup => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('El archivo no contiene JSON válido.');
  }

  if (!isRecord(parsed)) {
    throw new Error('El archivo de respaldo no tiene un formato válido.');
  }
  if (parsed.format !== LIBRARY_BACKUP_FORMAT) {
    throw new Error('El archivo no es un respaldo de Musie.');
  }
  if (parsed.version !== LIBRARY_BACKUP_VERSION) {
    throw new Error('La versión de este respaldo todavía no es compatible.');
  }

  const repeatMode =
    parsed.repeatMode === 'all' || parsed.repeatMode === 'one' ? parsed.repeatMode : 'off';

  return {
    format: LIBRARY_BACKUP_FORMAT,
    version: LIBRARY_BACKUP_VERSION,
    exportedAt:
      typeof parsed.exportedAt === 'number' && Number.isFinite(parsed.exportedAt)
        ? parsed.exportedAt
        : Date.now(),
    libraryTracks: normalizeTrackArray(parsed.libraryTracks),
    playlistTracks: normalizeTrackArray(parsed.playlistTracks),
    favoriteTrackIds: normalizeStringArray(parsed.favoriteTrackIds),
    albums: normalizeAlbums(parsed.albums),
    playlists: normalizePlaylists(parsed.playlists),
    volume:
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : 0.5,
    eqBands: normalizeEqBands(parsed.eqBands),
    eqPreset: normalizeEqPreset(parsed.eqPreset),
    eqEnabled: typeof parsed.eqEnabled === 'boolean' ? parsed.eqEnabled : true,
    shuffleEnabled: typeof parsed.shuffleEnabled === 'boolean' ? parsed.shuffleEnabled : false,
    repeatMode,
  };
};
