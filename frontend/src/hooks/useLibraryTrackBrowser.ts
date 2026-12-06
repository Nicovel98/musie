import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../types/track';
import { reportClientError } from '../services/errorReporter';
import { libraryDatabase } from '../store/libraryDatabase';

const TRACKS_PER_PAGE = 100;

export const reportLibraryTrackBrowserError = (error: unknown) => {
  reportClientError('persistence', 'library-page', error);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('musie-storage-error'));
  }
};

export const getLibraryTrackById = async (trackId: string, cachedTracks: Track[]) => {
  const cachedTrack = cachedTracks.find((track) => track.id === trackId);
  if (cachedTrack) return cachedTrack;
  if (!libraryDatabase.isSupported()) {
    throw new Error('IndexedDB is unavailable for tracks outside the in-memory library page.');
  }

  const [track] = await libraryDatabase.getTracksByIds([trackId]);
  if (!track) throw new Error('The selected library track is no longer available.');
  return track;
};

interface TrackBrowserPage {
  key: string;
  tracks: Track[];
  nextCursor: string | null;
  failed: boolean;
}

export const useLibraryTrackBrowser = (fallbackTracks: Track[]) => {
  const [query, setQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [page, setPage] = useState<TrackBrowserPage | null>(null);
  const cursors = useRef(new Map<string, string>());
  const normalizedQuery = query.trim().toLowerCase();
  const databasePagingEnabled = libraryDatabase.isSupported();
  const filterKey = normalizedQuery;
  const filteredFallbackTracks = useMemo(() => {
    if (databasePagingEnabled) return [];
    return fallbackTracks.filter(
      (track) =>
        !normalizedQuery ||
        track.title.toLowerCase().includes(normalizedQuery) ||
        track.artist.toLowerCase().includes(normalizedQuery)
    );
  }, [databasePagingEnabled, fallbackTracks, normalizedQuery]);
  const fallbackPageCount = Math.max(1, Math.ceil(filteredFallbackTracks.length / TRACKS_PER_PAGE));
  const activePageIndex = databasePagingEnabled
    ? pageIndex
    : Math.min(pageIndex, fallbackPageCount - 1);
  const activeRequestKey = JSON.stringify([filterKey, activePageIndex]);
  const activePage = page?.key === activeRequestKey ? page : null;
  const isLoading = databasePagingEnabled && !activePage;
  const activePageTrackIds = useMemo(
    () => new Set(activePage?.tracks.map((track) => track.id) ?? []),
    [activePage]
  );
  const fallbackTracksById = useMemo(
    () =>
      new Map(
        fallbackTracks
          .filter((track) => activePageTrackIds.has(track.id))
          .map((track) => [track.id, track])
      ),
    [activePageTrackIds, fallbackTracks]
  );
  const tracks = useMemo(() => {
    if (!databasePagingEnabled) {
      return filteredFallbackTracks
        .slice(activePageIndex * TRACKS_PER_PAGE, (activePageIndex + 1) * TRACKS_PER_PAGE)
        .map((track) => ({ ...track }));
    }

    return (
      activePage?.tracks.map((track) => ({
        ...track,
        ...fallbackTracksById.get(track.id),
      })) ?? []
    );
  }, [
    activePage,
    activePageIndex,
    databasePagingEnabled,
    fallbackTracksById,
    filteredFallbackTracks,
  ]);
  const hasPreviousPage = activePageIndex > 0;
  const hasNextPage = databasePagingEnabled
    ? Boolean(activePage?.nextCursor)
    : activePageIndex < fallbackPageCount - 1;
  const pageCount = databasePagingEnabled ? null : fallbackPageCount;

  useEffect(() => {
    if (!databasePagingEnabled) return;

    let isActive = true;
    const cursor = activePageIndex === 0 ? undefined : cursors.current.get(activeRequestKey);
    const pageRequest =
      activePageIndex > 0 && !cursor
        ? Promise.reject(new Error('The requested library page cursor is unavailable.'))
        : libraryDatabase.getTrackPage({
            limit: TRACKS_PER_PAGE,
            sort: 'recent',
            query: normalizedQuery || undefined,
            cursor,
          });

    void pageRequest
      .then((result) => {
        if (!isActive) return;
        if (result.nextCursor) {
          cursors.current.set(JSON.stringify([filterKey, activePageIndex + 1]), result.nextCursor);
        }
        setPage({
          key: activeRequestKey,
          tracks: result.tracks,
          nextCursor: result.nextCursor,
          failed: false,
        });
      })
      .catch((error: unknown) => {
        if (!isActive) return;
        reportLibraryTrackBrowserError(error);
        setPage({ key: activeRequestKey, tracks: [], nextCursor: null, failed: true });
      });

    return () => {
      isActive = false;
    };
  }, [activePageIndex, activeRequestKey, databasePagingEnabled, filterKey, normalizedQuery]);

  const updateQuery = (nextQuery: string) => {
    cursors.current.clear();
    setPageIndex(0);
    setQuery(nextQuery);
  };

  const changePage = (nextPageIndex: number) => {
    const nextIndex = databasePagingEnabled
      ? Math.max(0, nextPageIndex)
      : Math.min(Math.max(0, nextPageIndex), fallbackPageCount - 1);
    if (nextIndex === activePageIndex) return;
    setPageIndex(nextIndex);
  };

  return {
    tracks,
    query,
    setQuery: updateQuery,
    pageIndex: activePageIndex,
    pageCount,
    hasPreviousPage,
    hasNextPage,
    isLoading,
    failed: Boolean(activePage?.failed),
    previousPage: () => changePage(activePageIndex - 1),
    nextPage: () => changePage(activePageIndex + 1),
  };
};
