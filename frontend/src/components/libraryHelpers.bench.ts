import { bench, describe } from 'vitest';
import type { Track } from '../types/track';
import { filterLibraryTracksByMode, sortLibraryTracks } from './libraryHelpers';

const createTracks = (count: number): Track[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `track-${index}`,
    title: `Track ${index}`,
    artist: `Artist ${index % 200}`,
    coverUrl: '',
    audioUrl: '',
    addedAt: 1,
  }));

const legacyRecentSort = (tracks: Track[]) =>
  [...tracks].sort((left, right) => {
    const leftAddedAt = left.addedAt ?? 0;
    const rightAddedAt = right.addedAt ?? 0;

    if (leftAddedAt !== rightAddedAt) return rightAddedAt - leftAddedAt;

    const leftIndex = tracks.findIndex((track) => track.id === left.id);
    const rightIndex = tracks.findIndex((track) => track.id === right.id);
    return rightIndex - leftIndex;
  });

const legacyFavoriteFilter = (tracks: Track[], favoriteTrackIds: string[]) =>
  tracks.filter((track) => favoriteTrackIds.includes(track.id));

const tenThousandTracks = createTracks(10_000);
const fiftyThousandTracks = createTracks(50_000);
const tenThousandFavoriteIds = tenThousandTracks.map((track) => track.id);
const fiftyThousandFavoriteIds = fiftyThousandTracks.map((track) => track.id);

describe('recent library sort with identical added timestamps', () => {
  bench(
    'legacy implementation - 10k tracks',
    () => {
      legacyRecentSort(tenThousandTracks);
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
  bench(
    'indexed implementation - 10k tracks',
    () => {
      sortLibraryTracks(tenThousandTracks, 'recent', [], 'library');
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
  bench(
    'indexed implementation - 50k tracks',
    () => {
      sortLibraryTracks(fiftyThousandTracks, 'recent', [], 'library');
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
});

describe('favorite library filter with all tracks favorited', () => {
  bench(
    'legacy implementation - 10k tracks',
    () => {
      legacyFavoriteFilter(tenThousandTracks, tenThousandFavoriteIds);
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
  bench(
    'indexed implementation - 10k tracks',
    () => {
      filterLibraryTracksByMode(tenThousandTracks, tenThousandFavoriteIds, true, 'library');
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
  bench(
    'indexed implementation - 50k tracks',
    () => {
      filterLibraryTracksByMode(fiftyThousandTracks, fiftyThousandFavoriteIds, true, 'library');
    },
    {
      time: 100,
      warmupTime: 50,
    }
  );
});
