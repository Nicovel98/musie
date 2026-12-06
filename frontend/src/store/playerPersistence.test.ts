import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, set } from 'idb-keyval';
import type { StorageValue } from 'zustand/middleware';
import { usePlayerStore } from './usePlayerStore';
import { libraryDatabase } from './libraryDatabase';
import * as trackMetadata from './trackMetadata';
import {
  createPersistedPlayerState,
  markLibraryCatalogCompacted,
  markLibraryCatalogUncompacted,
  playerStorage,
  type PersistedPlayerState,
} from './playerPersistence';

const storedValues = vi.hoisted(() => new Map<string, unknown>());

vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => storedValues.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => {
    storedValues.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    storedValues.delete(key);
  }),
}));

const createTrack = (id: string) => ({
  id,
  title: `Track ${id}`,
  artist: 'Test artist',
  coverUrl: '',
  audioUrl: 'https://example.com/audio.mp3',
  source: 'remote' as const,
});

describe('player library persistence compaction', () => {
  beforeEach(() => {
    storedValues.clear();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    markLibraryCatalogUncompacted();
  });

  it('stores a bounded metadata page while preserving every library ID', () => {
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    const tracks = Array.from({ length: 205 }, (_, index) => createTrack(`track-${index}`));
    const state = {
      ...usePlayerStore.getState(),
      libraryTracks: tracks,
      libraryTrackIds: tracks.map((track) => track.id),
    };
    markLibraryCatalogCompacted();

    const persisted = createPersistedPlayerState(state);

    expect(persisted.libraryTracks).toHaveLength(100);
    expect(persisted.libraryTrackIds).toEqual(tracks.map((track) => track.id));
    expect(persisted.libraryCatalogCompacted).toBe(true);
    expect(persisted.audioFiles).toEqual({});
  });

  it('migrates a legacy snapshot once, verifies IDs, then avoids migrating compacted data', async () => {
    const tracks = Array.from({ length: 205 }, (_, index) => createTrack(`track-${index}`));
    const ids = tracks.map((track) => track.id);
    const legacyValue: StorageValue<PersistedPlayerState> = {
      version: 9,
      state: {
        ...createPersistedPlayerState({
          ...usePlayerStore.getState(),
          libraryTracks: tracks,
          libraryTrackIds: ids,
        }),
        libraryCatalogCompacted: false,
      },
    };
    storedValues.set('musie-pwa-storage', legacyValue);

    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    const migrateLegacyData = vi.spyOn(libraryDatabase, 'migrateLegacyData').mockResolvedValue({
      alreadyComplete: false,
      trackCount: tracks.length,
      audioCount: 0,
      collectionCount: 0,
      sourceSignature: 'legacy',
      missingAudioTrackIds: [],
      legacyAudioCompacted: false,
    });
    vi.spyOn(libraryDatabase, 'getTrackIds').mockResolvedValue(ids);
    vi.spyOn(libraryDatabase, 'getTrackPage').mockResolvedValue({
      tracks: tracks.slice(-100),
      nextCursor: null,
    });

    const compacted = await playerStorage.getItem('musie-pwa-storage');
    expect(compacted?.state.libraryTracks).toHaveLength(100);
    expect(compacted?.state.libraryTrackIds).toEqual(ids);
    expect(compacted?.state.libraryCatalogCompacted).toBe(true);
    expect(compacted?.state.audioFiles).toEqual({});
    expect(vi.mocked(set)).toHaveBeenCalledWith('musie-pwa-storage', compacted);

    storedValues.set('musie-pwa-storage', compacted);
    await playerStorage.getItem('musie-pwa-storage');

    expect(migrateLegacyData).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('keeps the complete legacy snapshot when migration finds missing local audio', async () => {
    const tracks = [{ ...createTrack('local-track'), source: 'local' as const, audioUrl: '' }];
    const legacyValue: StorageValue<PersistedPlayerState> = {
      version: 9,
      state: createPersistedPlayerState({
        ...usePlayerStore.getState(),
        libraryTracks: tracks,
        libraryTrackIds: ['local-track'],
      }),
    };
    storedValues.set('musie-pwa-storage', legacyValue);

    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    vi.spyOn(libraryDatabase, 'migrateLegacyData').mockResolvedValue({
      alreadyComplete: false,
      trackCount: 1,
      audioCount: 0,
      collectionCount: 0,
      sourceSignature: 'legacy',
      missingAudioTrackIds: ['local-track'],
      legacyAudioCompacted: false,
    });

    const result = await playerStorage.getItem('musie-pwa-storage');

    expect(result).toBe(legacyValue);
    expect(result?.state.libraryTracks).toHaveLength(1);
    expect(result?.state.libraryCatalogCompacted).not.toBe(true);
    expect(set).not.toHaveBeenCalled();
  });

  it('reports IndexedDB loss without re-migrating a compacted snapshot', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const tracks = Array.from({ length: 100 }, (_, index) => createTrack(`track-${index}`));
    const value: StorageValue<PersistedPlayerState> = {
      version: 10,
      state: {
        ...createPersistedPlayerState({
          ...usePlayerStore.getState(),
          libraryTracks: tracks,
          libraryTrackIds: Array.from({ length: 205 }, (_, index) => `track-${index}`),
        }),
        libraryCatalogCompacted: true,
        libraryTrackIds: Array.from({ length: 205 }, (_, index) => `track-${index}`),
      },
    };
    storedValues.set('musie-pwa-storage', value);
    markLibraryCatalogCompacted();
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(false);
    const migrateLegacyData = vi.spyOn(libraryDatabase, 'migrateLegacyData');

    const result = await playerStorage.getItem('musie-pwa-storage');

    expect(result).toBe(value);
    expect(result?.state.libraryTrackIds).toHaveLength(205);
    expect(migrateLegacyData).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      '[musie:error]',
      expect.objectContaining({
        category: 'persistence',
        context: 'library-migration',
      })
    );
  });

  it('expands a compacted catalog before falling back from an IndexedDB write failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const catalog = Array.from({ length: 205 }, (_, index) => createTrack(`track-${index}`));
    usePlayerStore.setState({
      libraryTracks: catalog.slice(-100),
      libraryTrackIds: catalog.map((track) => track.id),
    });
    markLibraryCatalogCompacted();
    vi.spyOn(trackMetadata, 'readTrackMetadata').mockResolvedValue({});
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    vi.spyOn(libraryDatabase, 'putTracksAndAudioBatch').mockRejectedValue(
      new Error('IndexedDB write failed')
    );
    vi.spyOn(libraryDatabase, 'getAllTracks').mockResolvedValue(catalog);

    await usePlayerStore.getState().addSongs([new File(['audio'], 'new-track.mp3')]);

    const state = usePlayerStore.getState();
    const persisted = createPersistedPlayerState(state);
    expect(state.libraryTracks).toHaveLength(206);
    expect(state.libraryTrackIds).toHaveLength(206);
    expect(state.libraryTracks.at(-1)?.fileData).toBeInstanceOf(File);
    expect(persisted.libraryTracks).toHaveLength(206);
    expect(persisted.libraryCatalogCompacted).toBe(false);
  });
});
