import type { AlbumCollection } from '../types/album';
import type { PlaylistCollection } from '../types/playlist';
import type { Track } from '../types/track';

const DATABASE_NAME = 'musie-library';
const DATABASE_VERSION = 2;
const TRACKS_STORE = 'tracks';
const AUDIO_STORE = 'audio';
const ARTWORK_STORE = 'artwork';
const COLLECTIONS_STORE = 'collections';
const META_STORE = 'meta';
const MIGRATION_META_KEY = 'legacy-player-state-v9';
const MIGRATION_BATCH_SIZE = 100;

export type LibraryCollection =
  | { type: 'album'; value: AlbumCollection }
  | { type: 'playlist'; value: PlaylistCollection };
export type LibrarySort = 'title' | 'artist' | 'recent';

export interface TrackPageRequest {
  limit: number;
  sort: LibrarySort;
  query?: string;
  trackIds?: readonly string[];
  cursor?: string;
}

export interface TrackPage {
  tracks: Omit<Track, 'fileData'>[];
  nextCursor: string | null;
}

export interface LongTracksResult {
  tracks: Omit<Track, 'fileData'>[];
  totalCount: number;
}

export interface TrackMetadataUpdate {
  trackId: string;
  metadata: Partial<
    Pick<Track, 'coverUrl' | 'durationSeconds' | 'lastPlayedAt' | 'playCount' | 'lyrics'>
  >;
}

export interface LegacyLibraryData {
  tracks: readonly Track[];
  audioFiles: Readonly<Record<string, Blob>>;
  collections: readonly LibraryCollection[];
}

export interface LibraryMigrationResult {
  alreadyComplete: boolean;
  trackCount: number;
  audioCount: number;
  collectionCount: number;
  missingAudioTrackIds: string[];
  sourceSignature: string;
  legacyAudioCompacted?: boolean;
}

interface StoredTrack extends Omit<Track, 'fileData'> {
  titleKey: string;
  artistKey: string;
  recentKey: [number, number];
  libraryOrder: number;
}

interface StoredCollection {
  key: string;
  type: LibraryCollection['type'];
  value: AlbumCollection | PlaylistCollection;
}

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });

const transactionDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
  });

const toStoredTrack = (track: Track, order: number): StoredTrack => {
  const metadata = { ...track };
  delete metadata.fileData;
  return {
    ...metadata,
    titleKey: track.title.toLowerCase(),
    artistKey: track.artist.toLowerCase(),
    recentKey: [track.addedAt ?? 0, order],
    libraryOrder: order,
  };
};

const fromStoredTrack = (row: StoredTrack): Omit<Track, 'fileData'> => {
  const track = { ...row };
  Reflect.deleteProperty(track, 'titleKey');
  Reflect.deleteProperty(track, 'artistKey');
  Reflect.deleteProperty(track, 'recentKey');
  Reflect.deleteProperty(track, 'libraryOrder');
  return track;
};

const cursorIndexForSort = (sort: LibrarySort) => {
  if (sort === 'title') return 'titleKey';
  if (sort === 'artist') return 'artistKey';
  return 'recentKey';
};

const cursorValue = (cursor: IDBCursorWithValue, sort: LibrarySort): string =>
  JSON.stringify({ key: cursor.key, sort });

const createSourceSignature = (
  tracks: readonly Track[],
  audioFiles: ReadonlyMap<string, Blob>,
  collections: readonly LibraryCollection[]
) => {
  let hash = 2166136261;
  const add = (value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }
  };

  tracks.forEach((track) => {
    const { fileData, ...metadata } = track;
    add(JSON.stringify(metadata));
    if (fileData) add(`${fileData.size}:${fileData.type}`);
  });
  Array.from(audioFiles.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .forEach(([id, blob]) => {
      const fileName = 'name' in blob && typeof blob.name === 'string' ? blob.name : '';
      const lastModified =
        'lastModified' in blob && typeof blob.lastModified === 'number' ? blob.lastModified : 0;
      add(JSON.stringify([id, blob.size, blob.type, fileName, lastModified]));
    });
  collections.forEach((collection) => add(JSON.stringify(collection)));

  return (hash >>> 0).toString(36);
};

const parseCursor = (value: string, sort: LibrarySort): IDBValidKey => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'key' in parsed &&
      'sort' in parsed &&
      parsed.sort === sort
    ) {
      return parsed.key as IDBValidKey;
    }
  } catch {
    // Invalid continuation tokens are rejected below.
  }
  throw new TypeError('Invalid library page cursor.');
};

export class LibraryDatabase {
  private databasePromise: Promise<IDBDatabase> | null = null;
  private readonly factory?: IDBFactory;
  private readonly keyRange?: typeof IDBKeyRange;

  constructor(factory?: IDBFactory, keyRange?: typeof IDBKeyRange) {
    this.factory = factory;
    this.keyRange = keyRange;
  }

  isSupported(): boolean {
    return (
      Boolean(this.factory ?? globalThis.indexedDB) &&
      Boolean(this.keyRange ?? globalThis.IDBKeyRange)
    );
  }

  private open(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise;
    const factory = this.factory ?? globalThis.indexedDB;
    if (!factory) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));

    this.databasePromise = new Promise((resolve, reject) => {
      const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = (event) => {
        const database = request.result;
        const transaction = request.transaction;
        if (!transaction) {
          throw new Error('Library database upgrade transaction is unavailable.');
        }

        let tracks: IDBObjectStore;
        if (event.oldVersion < 1) {
          tracks = database.createObjectStore(TRACKS_STORE, { keyPath: 'id' });
          tracks.createIndex('titleKey', ['titleKey', 'id'], { unique: true });
          tracks.createIndex('artistKey', ['artistKey', 'id'], { unique: true });
          tracks.createIndex('recentKey', ['recentKey', 'id'], { unique: true });
          database.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
          database.createObjectStore(ARTWORK_STORE, { keyPath: 'id' });
          database.createObjectStore(COLLECTIONS_STORE, { keyPath: 'key' });
          database.createObjectStore(META_STORE, { keyPath: 'key' });
        } else {
          tracks = transaction.objectStore(TRACKS_STORE);
        }

        if (event.oldVersion < 2) {
          tracks.createIndex('libraryOrder', 'libraryOrder');
          const cursorRequest = tracks.openCursor();
          let nextOrder = 0;
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;

            const row = cursor.value as StoredTrack;
            const recentOrder = row.recentKey?.[1];
            const libraryOrder =
              typeof recentOrder === 'number' && Number.isSafeInteger(recentOrder)
                ? recentOrder
                : nextOrder;
            cursor.update({ ...row, libraryOrder });
            nextOrder = Math.max(nextOrder + 1, libraryOrder + 1);
            cursor.continue();
          };
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => {
        this.databasePromise = null;
        reject(request.error ?? new Error('Could not open the library database.'));
      };
      request.onblocked = () => {
        this.databasePromise = null;
        reject(new Error('Library database upgrade is blocked by another open tab.'));
      };
    });

    return this.databasePromise;
  }

  async putTrackBatch(tracks: readonly Track[], firstOrder: number): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE, 'readwrite');
    const store = transaction.objectStore(TRACKS_STORE);
    tracks.forEach((track, index) => store.put(toStoredTrack(track, firstOrder + index)));
    await transactionDone(transaction);
  }

  async putTracksAndAudioBatch(tracks: readonly Track[]): Promise<void> {
    if (tracks.length === 0) return;

    const database = await this.open();
    const transaction = database.transaction([TRACKS_STORE, AUDIO_STORE], 'readwrite');
    const trackStore = transaction.objectStore(TRACKS_STORE);
    const audioStore = transaction.objectStore(AUDIO_STORE);
    const completion = transactionDone(transaction);
    const orderRequest = trackStore.index('libraryOrder').openCursor(null, 'prev');
    orderRequest.onsuccess = () => {
      const lastOrder = (orderRequest.result?.value as StoredTrack | undefined)?.libraryOrder ?? -1;
      tracks.forEach((track, index) => {
        trackStore.put(toStoredTrack(track, lastOrder + index + 1));
        if (track.fileData) audioStore.put({ id: track.id, blob: track.fileData });
      });
    };
    orderRequest.onerror = () => {
      transaction.abort();
    };
    await completion;
  }

  async getTrack(trackId: string): Promise<Omit<Track, 'fileData'> | undefined> {
    const database = await this.open();
    const row = await requestResult<StoredTrack | undefined>(
      database.transaction(TRACKS_STORE).objectStore(TRACKS_STORE).get(trackId)
    );
    return row ? fromStoredTrack(row) : undefined;
  }

  async getTracksByIds(trackIds: readonly string[]): Promise<Omit<Track, 'fileData'>[]> {
    if (trackIds.length === 0) return [];

    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE);
    const store = transaction.objectStore(TRACKS_STORE);
    const requests = trackIds.map((trackId) =>
      requestResult<StoredTrack | undefined>(store.get(trackId))
    );
    const rows = await Promise.all(requests);
    await transactionDone(transaction);
    return rows.filter((row): row is StoredTrack => Boolean(row)).map(fromStoredTrack);
  }

  async getAllTracks(): Promise<Omit<Track, 'fileData'>[]> {
    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE);
    const rows = await requestResult<StoredTrack[]>(
      transaction.objectStore(TRACKS_STORE).index('libraryOrder').getAll()
    );
    await transactionDone(transaction);
    return rows.map(fromStoredTrack);
  }

  async getTracksWithLyrics(): Promise<Omit<Track, 'fileData'>[]> {
    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE);
    const cursorRequest = transaction.objectStore(TRACKS_STORE).index('libraryOrder').openCursor();
    const tracks: StoredTrack[] = [];

    await new Promise<void>((resolve, reject) => {
      cursorRequest.onerror = () =>
        reject(cursorRequest.error ?? new Error('Could not read tracks with lyrics.'));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }
        const row = cursor.value as StoredTrack;
        if (row.lyrics) tracks.push(row);
        cursor.continue();
      };
    });
    await transactionDone(transaction);
    return tracks.map(fromStoredTrack);
  }

  async getLongestTracks(limit = 5): Promise<LongTracksResult> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError('Long track limit must be between 1 and 100.');
    }

    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE);
    const cursorRequest = transaction.objectStore(TRACKS_STORE).index('libraryOrder').openCursor();
    const tracks: StoredTrack[] = [];
    let totalCount = 0;

    await new Promise<void>((resolve, reject) => {
      cursorRequest.onerror = () =>
        reject(cursorRequest.error ?? new Error('Could not read long library tracks.'));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }

        const row = cursor.value as StoredTrack;
        if ((row.durationSeconds ?? 0) > 15 * 60) {
          totalCount += 1;
          tracks.push(row);
          tracks.sort((left, right) => (right.durationSeconds ?? 0) - (left.durationSeconds ?? 0));
          if (tracks.length > limit) tracks.pop();
        }
        cursor.continue();
      };
    });
    await transactionDone(transaction);

    return { tracks: tracks.map(fromStoredTrack), totalCount };
  }

  async getTrackIds(): Promise<string[]> {
    const database = await this.open();
    const ids = await requestResult<IDBValidKey[]>(
      database
        .transaction(TRACKS_STORE)
        .objectStore(TRACKS_STORE)
        .index('libraryOrder')
        .getAllKeys()
    );
    return ids.filter((id): id is string => typeof id === 'string');
  }

  async getTrackCount(): Promise<number> {
    const database = await this.open();
    return requestResult<number>(
      database.transaction(TRACKS_STORE).objectStore(TRACKS_STORE).count()
    );
  }

  async updateTrackMetadataBatch(updates: readonly TrackMetadataUpdate[]): Promise<void> {
    if (updates.length === 0) return;

    const database = await this.open();
    const transaction = database.transaction(TRACKS_STORE, 'readwrite');
    const store = transaction.objectStore(TRACKS_STORE);
    updates.forEach(({ trackId, metadata }) => {
      const request = store.get(trackId);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, ...metadata });
      };
    });
    await transactionDone(transaction);
  }

  async getTrackPage(request: TrackPageRequest): Promise<TrackPage> {
    if (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > 500) {
      throw new RangeError('Track page limit must be between 1 and 500.');
    }

    const database = await this.open();
    const sort = request.sort;
    const direction: IDBCursorDirection = sort === 'recent' ? 'prev' : 'next';
    const indexName = cursorIndexForSort(sort);
    const keyRange = this.keyRange ?? globalThis.IDBKeyRange;
    if (!keyRange) throw new Error('IndexedDB key ranges are unavailable in this browser.');
    const range = request.cursor
      ? sort === 'recent'
        ? keyRange.upperBound(parseCursor(request.cursor, sort), true)
        : keyRange.lowerBound(parseCursor(request.cursor, sort), true)
      : undefined;
    const transaction = database.transaction(TRACKS_STORE);
    const index = transaction.objectStore(TRACKS_STORE).index(indexName);
    const query = request.query?.trim().toLowerCase() ?? '';
    const trackIdSet = request.trackIds ? new Set(request.trackIds) : null;
    const tracks: Omit<Track, 'fileData'>[] = [];
    let nextCursor: string | null = null;
    let lastCursor: string | null = null;

    await new Promise<void>((resolve, reject) => {
      const cursorRequest = index.openCursor(range, direction);
      cursorRequest.onerror = () =>
        reject(cursorRequest.error ?? new Error('Could not read the library page.'));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor || tracks.length > request.limit) {
          resolve();
          return;
        }

        const row = cursor.value as StoredTrack;
        const matchesIds = !trackIdSet || trackIdSet.has(row.id);
        const matchesQuery =
          !query || row.titleKey.includes(query) || row.artistKey.includes(query);
        if (matchesIds && matchesQuery) {
          if (tracks.length === request.limit) {
            nextCursor = lastCursor;
            resolve();
            return;
          }
          tracks.push(fromStoredTrack(row));
          lastCursor = cursorValue(cursor, sort);
        }
        cursor.continue();
      };
    });
    await transactionDone(transaction);

    return { tracks, nextCursor };
  }

  async deleteTrack(trackId: string): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(
      [TRACKS_STORE, AUDIO_STORE, ARTWORK_STORE],
      'readwrite'
    );
    transaction.objectStore(TRACKS_STORE).delete(trackId);
    transaction.objectStore(AUDIO_STORE).delete(trackId);
    transaction.objectStore(ARTWORK_STORE).delete(trackId);
    await transactionDone(transaction);
  }

  async clearLibraryTracks(): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(
      [TRACKS_STORE, AUDIO_STORE, ARTWORK_STORE, COLLECTIONS_STORE],
      'readwrite'
    );
    transaction.objectStore(TRACKS_STORE).clear();
    transaction.objectStore(AUDIO_STORE).clear();
    transaction.objectStore(ARTWORK_STORE).clear();

    const collections = transaction.objectStore(COLLECTIONS_STORE);
    const cursorRequest = collections.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      if ((cursor.value as StoredCollection).type === 'album') cursor.delete();
      cursor.continue();
    };
    await transactionDone(transaction);
  }

  async putAudio(trackId: string, blob: Blob): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(AUDIO_STORE, 'readwrite');
    transaction.objectStore(AUDIO_STORE).put({ id: trackId, blob });
    await transactionDone(transaction);
  }

  private async putAudioBatch(entries: readonly [string, Blob][]): Promise<void> {
    if (entries.length === 0) return;
    const database = await this.open();
    const transaction = database.transaction(AUDIO_STORE, 'readwrite');
    const store = transaction.objectStore(AUDIO_STORE);
    entries.forEach(([id, blob]) => store.put({ id, blob }));
    await transactionDone(transaction);
  }

  private async pruneAudioFiles(retainedTrackIds: ReadonlySet<string>): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(AUDIO_STORE, 'readwrite');
    const cursorRequest = transaction.objectStore(AUDIO_STORE).openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      if (typeof cursor.primaryKey !== 'string' || !retainedTrackIds.has(cursor.primaryKey)) {
        cursor.delete();
      }
      cursor.continue();
    };
    await transactionDone(transaction);
  }

  private async clearMigrationStores(preserveAudio = false): Promise<void> {
    const database = await this.open();
    const storeNames = preserveAudio
      ? [TRACKS_STORE, ARTWORK_STORE, COLLECTIONS_STORE]
      : [TRACKS_STORE, AUDIO_STORE, ARTWORK_STORE, COLLECTIONS_STORE];
    const transaction = database.transaction(storeNames, 'readwrite');
    transaction.objectStore(TRACKS_STORE).clear();
    if (!preserveAudio) transaction.objectStore(AUDIO_STORE).clear();
    transaction.objectStore(ARTWORK_STORE).clear();
    transaction.objectStore(COLLECTIONS_STORE).clear();
    await transactionDone(transaction);
  }

  async getAudio(trackId: string): Promise<Blob | undefined> {
    const database = await this.open();
    const record = await requestResult<{ id: string; blob: Blob } | undefined>(
      database.transaction(AUDIO_STORE).objectStore(AUDIO_STORE).get(trackId)
    );
    return record?.blob;
  }

  async putArtwork(trackId: string, artwork: Blob): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(ARTWORK_STORE, 'readwrite');
    transaction.objectStore(ARTWORK_STORE).put({ id: trackId, artwork });
    await transactionDone(transaction);
  }

  async getArtwork(trackId: string): Promise<Blob | undefined> {
    const database = await this.open();
    const record = await requestResult<{ id: string; artwork: Blob } | undefined>(
      database.transaction(ARTWORK_STORE).objectStore(ARTWORK_STORE).get(trackId)
    );
    return record?.artwork;
  }

  async putCollection(collection: LibraryCollection): Promise<void> {
    const database = await this.open();
    const record: StoredCollection = {
      key: `${collection.type}:${collection.value.id}`,
      ...collection,
    };
    const transaction = database.transaction(COLLECTIONS_STORE, 'readwrite');
    transaction.objectStore(COLLECTIONS_STORE).put(record);
    await transactionDone(transaction);
  }

  async deleteCollection(type: LibraryCollection['type'], collectionId: string): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(COLLECTIONS_STORE, 'readwrite');
    transaction.objectStore(COLLECTIONS_STORE).delete(`${type}:${collectionId}`);
    await transactionDone(transaction);
  }

  async getCollections(type?: LibraryCollection['type']): Promise<LibraryCollection[]> {
    const database = await this.open();
    const rows = await requestResult<StoredCollection[]>(
      database.transaction(COLLECTIONS_STORE).objectStore(COLLECTIONS_STORE).getAll()
    );
    return rows
      .filter((row) => !type || row.type === type)
      .map(
        ({ type: collectionType, value }) => ({ type: collectionType, value }) as LibraryCollection
      );
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const database = await this.open();
    const record = await requestResult<{ key: string; value: T } | undefined>(
      database.transaction(META_STORE).objectStore(META_STORE).get(key)
    );
    return record?.value;
  }

  async putMeta<T>(key: string, value: T): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(META_STORE, 'readwrite');
    transaction.objectStore(META_STORE).put({ key, value });
    await transactionDone(transaction);
  }

  async markLegacyAudioCompacted(): Promise<void> {
    const migration = await this.getMeta<LibraryMigrationResult>(MIGRATION_META_KEY);
    if (!migration || migration.legacyAudioCompacted) return;
    await this.putMeta(MIGRATION_META_KEY, { ...migration, legacyAudioCompacted: true });
  }

  async migrateLegacyData(data: LegacyLibraryData): Promise<LibraryMigrationResult> {
    const uniqueTracks = Array.from(
      new Map(data.tracks.map((track) => [track.id, track])).values()
    );
    const audioFiles = new Map(
      Object.entries(data.audioFiles).filter(
        (entry): entry is [string, Blob] => entry[1] instanceof Blob
      )
    );
    uniqueTracks.forEach((track) => {
      if (track.fileData) audioFiles.set(track.id, track.fileData);
    });
    const expectedCounts = {
      trackCount: uniqueTracks.length,
      audioCount: audioFiles.size,
      collectionCount: data.collections.length,
      sourceSignature: createSourceSignature(uniqueTracks, audioFiles, data.collections),
    };
    const previousResult = await this.getMeta<LibraryMigrationResult>(MIGRATION_META_KEY);
    if (
      previousResult &&
      previousResult.trackCount === expectedCounts.trackCount &&
      previousResult.audioCount === expectedCounts.audioCount &&
      previousResult.collectionCount === expectedCounts.collectionCount &&
      previousResult.sourceSignature === expectedCounts.sourceSignature
    ) {
      return { ...previousResult, alreadyComplete: true };
    }

    if (previousResult && audioFiles.size === 0) {
      const database = await this.open();
      const readTransaction = database.transaction(
        [TRACKS_STORE, AUDIO_STORE, COLLECTIONS_STORE],
        'readonly'
      );
      const [trackKeys, audioKeys, collectionKeys] = await Promise.all([
        requestResult(readTransaction.objectStore(TRACKS_STORE).getAllKeys()),
        requestResult(readTransaction.objectStore(AUDIO_STORE).getAllKeys()),
        requestResult(readTransaction.objectStore(COLLECTIONS_STORE).getAllKeys()),
      ]);
      await transactionDone(readTransaction);
      const expectedTrackIds = uniqueTracks.map((track) => track.id);
      const expectedCollectionKeys = data.collections.map(
        (collection) => `${collection.type}:${collection.value.id}`
      );
      const hasSameKeys = (actualKeys: IDBValidKey[], expectedKeys: string[]) => {
        if (actualKeys.length !== expectedKeys.length) return false;
        const keySet = new Set(actualKeys);
        return expectedKeys.every((key) => keySet.has(key));
      };

      if (
        hasSameKeys(trackKeys, expectedTrackIds) &&
        hasSameKeys(collectionKeys, expectedCollectionKeys)
      ) {
        const audioTrackIds = new Set(
          audioKeys.filter((key): key is string => typeof key === 'string')
        );
        const result: LibraryMigrationResult = {
          ...previousResult,
          alreadyComplete: true,
          trackCount: expectedTrackIds.length,
          audioCount: audioKeys.length,
          collectionCount: expectedCollectionKeys.length,
          missingAudioTrackIds: uniqueTracks
            .filter((track) => track.source === 'local' && !audioTrackIds.has(track.id))
            .map((track) => track.id),
          sourceSignature: expectedCounts.sourceSignature,
          legacyAudioCompacted: true,
        };
        await this.putMeta(MIGRATION_META_KEY, result);
        return result;
      }
    }

    const preserveExistingAudio = Boolean(
      previousResult?.legacyAudioCompacted || (previousResult && audioFiles.size === 0)
    );
    await this.clearMigrationStores(preserveExistingAudio);
    for (let index = 0; index < uniqueTracks.length; index += MIGRATION_BATCH_SIZE) {
      await this.putTrackBatch(uniqueTracks.slice(index, index + MIGRATION_BATCH_SIZE), index);
    }
    const audioEntries = Array.from(audioFiles.entries());
    for (let index = 0; index < audioEntries.length; index += MIGRATION_BATCH_SIZE) {
      await this.putAudioBatch(audioEntries.slice(index, index + MIGRATION_BATCH_SIZE));
    }
    if (preserveExistingAudio) {
      await this.pruneAudioFiles(new Set(uniqueTracks.map((track) => track.id)));
    }
    for (const collection of data.collections) {
      await this.putCollection(collection);
    }

    const database = await this.open();
    const readTransaction = database.transaction(
      [TRACKS_STORE, AUDIO_STORE, COLLECTIONS_STORE],
      'readonly'
    );
    const [trackCount, audioCount, collectionCount, actualAudioKeys] = await Promise.all([
      requestResult(readTransaction.objectStore(TRACKS_STORE).count()),
      requestResult(readTransaction.objectStore(AUDIO_STORE).count()),
      requestResult(readTransaction.objectStore(COLLECTIONS_STORE).count()),
      requestResult(readTransaction.objectStore(AUDIO_STORE).getAllKeys()),
    ]);
    await transactionDone(readTransaction);
    if (
      trackCount !== expectedCounts.trackCount ||
      (!preserveExistingAudio && audioCount !== expectedCounts.audioCount) ||
      collectionCount !== expectedCounts.collectionCount
    ) {
      throw new Error('Legacy library migration verification failed.');
    }

    const audioTrackIds = new Set(
      actualAudioKeys.filter((key): key is string => typeof key === 'string')
    );
    const result: LibraryMigrationResult = {
      alreadyComplete: false,
      trackCount: expectedCounts.trackCount,
      audioCount,
      collectionCount: expectedCounts.collectionCount,
      sourceSignature: expectedCounts.sourceSignature,
      missingAudioTrackIds: uniqueTracks
        .filter((track) => track.source === 'local' && !audioTrackIds.has(track.id))
        .map((track) => track.id),
      legacyAudioCompacted: previousResult?.legacyAudioCompacted ?? false,
    };
    await this.putMeta(MIGRATION_META_KEY, result);
    return result;
  }
}

export const libraryDatabase = new LibraryDatabase();
