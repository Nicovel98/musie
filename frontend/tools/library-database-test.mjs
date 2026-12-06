#!/usr/bin/env node
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const host = '127.0.0.1';
const port = 4177;
const baseUrl = `http://${host}:${port}/musie/`;
const viteEntry = path.resolve('node_modules/vite/bin/vite.js');
const server = spawn(
  process.execPath,
  [viteEntry, '--host', host, '--port', String(port), '--strictPort'],
  { cwd: process.cwd(), stdio: 'pipe' }
);
let serverOutput = '';
server.stdout.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverOutput += chunk.toString();
});

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitForServer = async (timeoutMs = 15000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Vite exited with code ${server.exitCode}\n${serverOutput}`);
    }

    try {
      if ((await fetch(baseUrl)).ok) return;
    } catch {
      // Wait until Vite is ready.
    }
    await sleep(100);
  }
  throw new Error(`Vite did not become ready\n${serverOutput}`);
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const versionOneDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('musie-library', 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        const tracks = database.createObjectStore('tracks', { keyPath: 'id' });
        tracks.createIndex('titleKey', ['titleKey', 'id'], { unique: true });
        tracks.createIndex('artistKey', ['artistKey', 'id'], { unique: true });
        tracks.createIndex('recentKey', ['recentKey', 'id'], { unique: true });
        database.createObjectStore('audio', { keyPath: 'id' });
        database.createObjectStore('artwork', { keyPath: 'id' });
        database.createObjectStore('collections', { keyPath: 'key' });
        database.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = versionOneDatabase.transaction('tracks', 'readwrite');
      transaction.objectStore('tracks').put({
        id: 'version-one-track',
        title: 'Version One',
        artist: 'Upgrade',
        coverUrl: '',
        audioUrl: '',
        titleKey: 'version one',
        artistKey: 'upgrade',
        recentKey: [1, 0],
      });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    versionOneDatabase.close();

    const { LibraryDatabase } = await import('/musie/src/store/libraryDatabase.ts');
    const database = new LibraryDatabase();
    const tracks = [
      {
        id: 'a',
        title: 'Alpha',
        artist: 'One',
        coverUrl: '',
        audioUrl: '',
        addedAt: 1,
        durationSeconds: 1800,
      },
      {
        id: 'b',
        title: 'Beta',
        artist: 'Two',
        coverUrl: '',
        audioUrl: '',
        addedAt: 1,
        durationSeconds: 2400,
      },
      {
        id: 'c',
        title: 'Charlie',
        artist: 'Three',
        coverUrl: '',
        audioUrl: '',
        addedAt: 2,
        durationSeconds: 2100,
      },
    ];

    const upgradedTrack = await database.getTrack('version-one-track');
    await database.deleteTrack('version-one-track');
    await database.putTrackBatch(tracks, 0);
    const libraryOrderIds = await database.getTrackIds();
    const tracksByIds = await database.getTracksByIds(['c', 'a', 'missing']);
    const allTracks = await database.getAllTracks();
    await database.updateTrackMetadataBatch([
      { trackId: 'b', metadata: { lyrics: { format: 'plain', text: 'Test lyrics' } } },
    ]);
    const tracksWithLyrics = await database.getTracksWithLyrics();
    const trackCount = await database.getTrackCount();
    const firstPage = await database.getTrackPage({ limit: 2, sort: 'title' });
    const secondPage = await database.getTrackPage({
      limit: 2,
      sort: 'title',
      cursor: firstPage.nextCursor ?? undefined,
    });
    const recent = await database.getTrackPage({ limit: 3, sort: 'recent' });
    const search = await database.getTrackPage({ limit: 2, sort: 'title', query: 'et' });
    const filteredPage = await database.getTrackPage({
      limit: 2,
      sort: 'title',
      trackIds: ['c', 'a'],
    });
    const blob = new Blob(['audio'], { type: 'audio/mpeg' });
    await database.putAudio('a', blob);
    await database.putArtwork('a', blob);
    await database.putCollection({
      type: 'playlist',
      value: {
        id: 'p',
        name: 'P',
        description: '',
        coverUrl: '',
        trackIds: [],
        createdAt: 1,
        updatedAt: 1,
      },
    });
    const audio = await database.getAudio('a');
    const artwork = await database.getArtwork('a');
    const collectionCount = (await database.getCollections('playlist')).length;
    await database.updateTrackMetadataBatch([
      { trackId: 'a', metadata: { durationSeconds: 42 } },
      { trackId: 'missing', metadata: { durationSeconds: 30 } },
    ]);
    const longestTracks = await database.getLongestTracks(1);
    const updatedTrackMetadata = await database.getTrack('a');
    await database.deleteCollection('playlist', 'p');
    const deletedCollectionCount = (await database.getCollections('playlist')).length;
    await database.putTracksAndAudioBatch([
      {
        id: 'atomic-import',
        title: 'Atomic import',
        artist: 'Test',
        coverUrl: '',
        audioUrl: '',
        fileData: blob,
        source: 'local',
      },
    ]);
    const importedTrack = await database.getTrack('atomic-import');
    const importedAudio = await database.getAudio('atomic-import');
    await database.deleteTrack('atomic-import');
    await database.deleteTrack('a');

    await database.deleteTrack('b');
    await database.deleteTrack('c');
    const migrationTracks = Array.from({ length: 205 }, (_, index) => ({
      id: `migrated-${index}`,
      title: `Migrated ${index}`,
      artist: 'Legacy',
      coverUrl: '',
      audioUrl: '',
      source: index === 204 ? 'local' : 'remote',
    }));
    const migrationData = {
      tracks: migrationTracks,
      audioFiles: { 'migrated-0': blob },
      collections: [
        {
          type: 'playlist',
          value: {
            id: 'p',
            name: 'P',
            description: '',
            coverUrl: '',
            trackIds: [],
            createdAt: 1,
            updatedAt: 1,
          },
        },
        {
          type: 'playlist',
          value: {
            id: 'legacy',
            name: 'Legacy playlist',
            description: '',
            coverUrl: '',
            trackIds: ['migrated-0'],
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
    };
    const migration = await database.migrateLegacyData(migrationData);
    const repeatedMigration = await database.migrateLegacyData(migrationData);
    const compactedMigration = await database.migrateLegacyData({
      ...migrationData,
      audioFiles: {},
    });
    const compactedAudio = await database.getAudio('migrated-0');
    const updatedMigrationData = {
      ...migrationData,
      tracks: migrationTracks.map((track, index) =>
        index === 0 ? { ...track, title: 'Updated legacy track' } : track
      ),
    };
    const updatedMigration = await database.migrateLegacyData(updatedMigrationData);
    const updatedTrack = await database.getTrack('migrated-0');
    const repeatedUpdatedMigration = await database.migrateLegacyData(updatedMigrationData);
    const migratedPage = await database.getTrackPage({ limit: 500, sort: 'title' });
    const legacyStorageDb = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('keyval')) {
          request.result.createObjectStore('keyval');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const legacyBlob = new Blob(['legacy-audio'], { type: 'audio/mpeg' });
    const legacyValue = {
      state: {
        libraryTracks: [
          {
            id: 'legacy-track',
            title: 'Legacy track',
            artist: 'Old library',
            coverUrl: '',
            audioUrl: '',
            source: 'local',
          },
        ],
        playlistTracks: [],
        audioFiles: { 'legacy-track': legacyBlob },
        favoriteTrackIds: [],
        volume: 0.5,
        currentTrack: null,
        playbackIndex: null,
        seek: 0,
        lastTrack: null,
        eqBands: [],
        eqPreset: 'flat',
        eqEnabled: true,
        shuffleEnabled: false,
        shuffleHistoryIds: [],
        repeatMode: 'off',
        playbackContext: 'library',
        albums: [],
        playlists: [],
      },
      version: 9,
    };
    await new Promise((resolve, reject) => {
      const transaction = legacyStorageDb.transaction('keyval', 'readwrite');
      transaction.objectStore('keyval').put(legacyValue, 'musie-pwa-storage');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    legacyStorageDb.close();
    const { playerStorage } = await import('/musie/src/store/playerPersistence.ts');
    await playerStorage.getItem('musie-pwa-storage');
    const legacyTrack = await database.getTrack('legacy-track');
    const legacyAudio = await database.getAudio('legacy-track');
    const legacySourceRetained = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => {
        const legacyDatabase = request.result;
        const transaction = request.result.transaction('keyval');
        const getRequest = transaction.objectStore('keyval').get('musie-pwa-storage');
        getRequest.onsuccess = () => {
          resolve(Boolean(getRequest.result));
          legacyDatabase.close();
        };
        getRequest.onerror = () => reject(getRequest.error);
      };
      request.onerror = () => reject(request.error);
    });
    const compactedLegacyAudioCount = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => {
        const legacyDatabase = request.result;
        const transaction = legacyDatabase.transaction('keyval');
        const getRequest = transaction.objectStore('keyval').get('musie-pwa-storage');
        getRequest.onsuccess = () => {
          resolve(Object.keys(getRequest.result?.state?.audioFiles ?? {}).length);
          legacyDatabase.close();
        };
        getRequest.onerror = () => reject(getRequest.error);
      };
      request.onerror = () => reject(request.error);
    });
    await playerStorage.getItem('musie-pwa-storage');
    const legacyAudioAfterSecondHydration = await database.getAudio('legacy-track');

    await database.clearLibraryTracks();
    const stressTracks = Array.from({ length: 10_000 }, (_, index) => ({
      id: `stress-${String(index).padStart(5, '0')}`,
      title: `Stress ${String(index).padStart(5, '0')}`,
      artist: 'Scale test',
      coverUrl: '',
      audioUrl: '',
      addedAt: index,
      source: 'remote',
    }));
    const stressWriteStartedAt = performance.now();
    for (let index = 0; index < stressTracks.length; index += 500) {
      await database.putTrackBatch(stressTracks.slice(index, index + 500), index);
    }
    const stressWriteDurationMs = performance.now() - stressWriteStartedAt;

    const stressReadStartedAt = performance.now();
    const stressTrackCount = await database.getTrackCount();
    const stressFirstPage = await database.getTrackPage({ limit: 100, sort: 'title' });
    const stressSecondPage = await database.getTrackPage({
      limit: 100,
      sort: 'title',
      cursor: stressFirstPage.nextCursor ?? undefined,
    });
    const stressSearch = await database.getTrackPage({
      limit: 100,
      sort: 'title',
      query: 'Stress 09999',
    });
    const stressTrackIdCount = (await database.getTrackIds()).length;
    const stressIndexedReadDurationMs = performance.now() - stressReadStartedAt;
    const stressExportStartedAt = performance.now();
    const stressExportCount = (await database.getAllTracks()).length;
    const stressExportDurationMs = performance.now() - stressExportStartedAt;

    await database.putCollection({
      type: 'album',
      value: {
        id: 'album-to-clear',
        name: 'Album to clear',
        artist: 'Test',
        trackIds: [],
        coverUrl: '',
        createdAt: 1,
      },
    });
    const playlistCountBeforeClear = (await database.getCollections('playlist')).length;
    await database.clearLibraryTracks();
    const collectionsAfterClear = await database.getCollections();
    const tracksAfterClear = await database.getTrackPage({ limit: 1, sort: 'title' });

    return {
      upgradedTrack: upgradedTrack?.title,
      libraryOrderIds,
      tracksByIds: tracksByIds.map((track) => track.id),
      allTrackIds: allTracks.map((track) => track.id),
      tracksWithLyrics: tracksWithLyrics.map((track) => track.id),
      trackCount,
      firstPage: firstPage.tracks.map((track) => track.id),
      secondPage: secondPage.tracks.map((track) => track.id),
      recent: recent.tracks.map((track) => track.id),
      search: search.tracks.map((track) => track.id),
      filteredPage: filteredPage.tracks.map((track) => track.id),
      audioSize: audio?.size,
      artworkSize: artwork?.size,
      collectionCount,
      updatedTrackDuration: updatedTrackMetadata?.durationSeconds,
      longestTrackIds: longestTracks.tracks.map((track) => track.id),
      longTrackCount: longestTracks.totalCount,
      deletedCollectionCount,
      importedTrack: importedTrack?.id,
      importedAudioSize: importedAudio?.size,
      deletedTrack: await database.getTrack('a'),
      deletedAudio: await database.getAudio('a'),
      migration,
      repeatedMigration,
      compactedMigration,
      compactedAudioSize: compactedAudio?.size,
      updatedMigration,
      updatedTrack,
      repeatedUpdatedMigration,
      migratedTrackCount: migratedPage.tracks.length,
      legacyTrack: legacyTrack?.id,
      legacyAudioSize: legacyAudio?.size,
      legacySourceRetained,
      compactedLegacyAudioCount,
      legacyAudioAfterSecondHydrationSize: legacyAudioAfterSecondHydration?.size,
      stressTrackCount,
      stressFirstPageCount: stressFirstPage.tracks.length,
      stressFirstPageLastId: stressFirstPage.tracks.at(-1)?.id,
      stressSecondPageCount: stressSecondPage.tracks.length,
      stressSecondPageFirstId: stressSecondPage.tracks[0]?.id,
      stressSearchIds: stressSearch.tracks.map((track) => track.id),
      stressTrackIdCount,
      stressExportCount,
      stressWriteDurationMs,
      stressIndexedReadDurationMs,
      stressExportDurationMs,
      playlistCountBeforeClear,
      playlistCountAfterClear: collectionsAfterClear.filter(
        (collection) => collection.type === 'playlist'
      ).length,
      albumCountAfterClear: collectionsAfterClear.filter(
        (collection) => collection.type === 'album'
      ).length,
      trackCountAfterClear: tracksAfterClear.tracks.length,
    };
  });

  assert(result.upgradedTrack === 'Version One', 'Existing v1 track was lost during upgrade.');
  assert(
    JSON.stringify(result.libraryOrderIds) === JSON.stringify(['a', 'b', 'c']),
    'Library-order index returned an incorrect ID sequence.'
  );
  assert(
    JSON.stringify(result.allTrackIds) === JSON.stringify(['a', 'b', 'c']),
    'Full-catalog export did not preserve library order.'
  );
  assert(
    JSON.stringify(result.tracksWithLyrics) === JSON.stringify(['b']),
    'Lyrics lookup returned the wrong catalog entries.'
  );
  assert(
    JSON.stringify(result.tracksByIds) === JSON.stringify(['c', 'a']) && result.trackCount === 3,
    'ID-based catalog lookups returned incorrect tracks or counts.'
  );
  assert(
    JSON.stringify(result.firstPage) === JSON.stringify(['a', 'b']),
    'First title page is incorrect.'
  );
  assert(JSON.stringify(result.secondPage) === JSON.stringify(['c']), 'Cursor page is incorrect.');
  assert(
    JSON.stringify(result.recent) === JSON.stringify(['c', 'b', 'a']),
    'Recent order is incorrect.'
  );
  assert(JSON.stringify(result.search) === JSON.stringify(['b']), 'Substring search is incorrect.');
  assert(
    JSON.stringify(result.filteredPage) === JSON.stringify(['a', 'c']),
    'ID-filtered library page is incorrect.'
  );
  assert(
    result.audioSize === 5 && result.artworkSize === 5,
    'Audio or artwork blob did not round-trip.'
  );
  assert(
    JSON.stringify(result.longestTrackIds) === JSON.stringify(['b']) && result.longTrackCount === 2,
    'Top long tracks or their total count are incorrect.'
  );
  assert(result.collectionCount === 1, 'Collection did not round-trip.');
  assert(
    result.updatedTrackDuration === 42 && result.deletedCollectionCount === 0,
    'Incremental track metadata or collection deletion failed.'
  );
  assert(
    result.importedTrack === 'atomic-import' && result.importedAudioSize === 5,
    'Imported metadata and audio did not persist together.'
  );
  assert(
    result.deletedTrack === undefined && result.deletedAudio === undefined,
    'Track deletion left data behind.'
  );
  assert(
    result.migration.trackCount === 205 &&
      result.migration.audioCount === 1 &&
      result.migration.missingAudioTrackIds[0] === 'migrated-204',
    'Batched migration counts or missing-blob report are incorrect.'
  );
  assert(
    result.repeatedMigration.alreadyComplete && result.migratedTrackCount === 205,
    'Repeated migration was not idempotent.'
  );
  assert(
    result.compactedMigration.alreadyComplete &&
      result.compactedAudioSize === 5 &&
      result.compactedMigration.audioCount === 1,
    `Compacted legacy audio should remain available after verified migration: ${JSON.stringify({
      result: result.compactedMigration,
      audioSize: result.compactedAudioSize,
    })}`
  );
  assert(
    !result.updatedMigration.alreadyComplete &&
      result.updatedTrack.title === 'Updated legacy track' &&
      result.repeatedUpdatedMigration.alreadyComplete,
    'Changed legacy snapshots were not refreshed idempotently.'
  );
  assert(
    result.legacyTrack === 'legacy-track' &&
      result.legacyAudioSize === 12 &&
      result.legacySourceRetained &&
      result.compactedLegacyAudioCount === 0 &&
      result.legacyAudioAfterSecondHydrationSize === 12,
    'Automatic migration did not copy the legacy state or preserve the source.'
  );
  assert(
    result.stressTrackCount === 10_000 &&
      result.stressTrackIdCount === 10_000 &&
      result.stressFirstPageCount === 100 &&
      result.stressFirstPageLastId === 'stress-00099' &&
      result.stressSecondPageCount === 100 &&
      result.stressSecondPageFirstId === 'stress-00100' &&
      JSON.stringify(result.stressSearchIds) === JSON.stringify(['stress-09999']) &&
      result.stressExportCount === 10_000,
    'The 10k-track catalog returned incorrect counts, pages, search results, or backup data.'
  );
  assert(
    result.stressWriteDurationMs < 30_000 &&
      result.stressIndexedReadDurationMs < 5_000 &&
      result.stressExportDurationMs < 10_000,
    `The 10k-track IndexedDB workload exceeded its performance budget: ${JSON.stringify({
      writeMs: result.stressWriteDurationMs,
      indexedReadMs: result.stressIndexedReadDurationMs,
      exportMs: result.stressExportDurationMs,
    })}`
  );
  assert(
    result.playlistCountBeforeClear === result.playlistCountAfterClear &&
      result.albumCountAfterClear === 0 &&
      result.trackCountAfterClear === 0,
    'Clearing the library should remove tracks and albums while preserving playlists.'
  );

  await page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tracks = Array.from({ length: 250 }, (_, index) => ({
      id: `page-track-${index}`,
      title: `Page track ${String(index).padStart(3, '0')}`,
      artist: 'Pagination test',
      coverUrl: '',
      audioUrl: '',
      addedAt: index,
      source: 'remote',
    }));
    await new Promise((resolve, reject) => {
      const transaction = database.transaction('keyval', 'readwrite');
      transaction.objectStore('keyval').put(
        {
          state: {
            libraryTracks: tracks,
            playlistTracks: [],
            audioFiles: {},
            favoriteTrackIds: [],
            volume: 0.5,
            currentTrack: null,
            playbackIndex: null,
            seek: 0,
            lastTrack: null,
            eqBands: [],
            eqPreset: 'flat',
            eqEnabled: true,
            shuffleEnabled: false,
            shuffleHistoryIds: [],
            repeatMode: 'off',
            playbackContext: 'library',
            albums: [],
            playlists: [],
          },
          version: 9,
        },
        'musie-pwa-storage'
      );
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page
    .locator('li')
    .filter({ hasText: /^Library$/ })
    .first()
    .click();
  await page.getByRole('tablist', { name: 'Sección de biblioteca' }).waitFor();
  const trackRows = page.locator('.library-track-row');
  await trackRows.first().waitFor();
  assert((await trackRows.count()) === 100, 'Initial library page should render 100 tracks.');
  const previousPageButton = page.getByRole('button', { name: 'Página anterior' });
  const nextPageButton = page.getByRole('button', { name: 'Página siguiente' });
  assert(
    await previousPageButton.isDisabled(),
    'Previous-page button should be disabled initially.'
  );
  await nextPageButton.click();
  await page.getByText('Page track 149', { exact: true }).waitFor();
  assert((await trackRows.count()) === 100, 'Second library page should render only 100 tracks.');
  const statusFocusedAfterNext = await page
    .getByRole('status')
    .evaluate((element) => document.activeElement === element);
  assert(statusFocusedAfterNext, 'Focus did not move to the page status after navigation.');
  await page.getByRole('button', { name: 'Página siguiente' }).click();
  await page.getByText('Page track 049', { exact: true }).waitFor();
  assert(
    (await trackRows.count()) === 50,
    'Final library page should render only remaining tracks.'
  );
  assert(
    await page.getByRole('button', { name: 'Página siguiente' }).isDisabled(),
    'Next-page button should be disabled on the final page.'
  );
  await page.getByRole('button', { name: 'Página anterior' }).click();
  await page.getByText('Page track 149', { exact: true }).waitFor();
  const statusFocused = await page
    .getByRole('status')
    .evaluate((element) => document.activeElement === element);
  assert(statusFocused, 'Focus did not move to the updated track count after the final page.');

  console.log(
    `Library test passed: migration, IndexedDB paging, blobs, collections, 10k catalog (${JSON.stringify(
      {
        writeMs: Math.round(result.stressWriteDurationMs),
        indexedReadMs: Math.round(result.stressIndexedReadDurationMs),
        exportMs: Math.round(result.stressExportDurationMs),
      }
    )}) and accessible list pagination.`
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill('SIGTERM');
  }
  await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(2000)]);
}
