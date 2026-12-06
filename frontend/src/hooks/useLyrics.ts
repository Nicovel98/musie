import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAutomaticLyrics } from '../store/lyricsProvider';
import { deleteCachedLyrics, readCachedLyrics, writeCachedLyrics } from '../store/lyricsStorage';
import { reportClientError } from '../services/errorReporter';
import type { LyricsDocument } from '../types/lyrics';
import type { Track } from '../types/track';

export const useLyrics = (
  track: Track | null,
  updateTrackLyrics: (trackId: string, lyrics: LyricsDocument | undefined) => void
) => {
  const [lyrics, setLyrics] = useState<LyricsDocument | null>(track?.lyrics ?? null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const updateTrackLyricsRef = useRef(updateTrackLyrics);
  const trackId = track?.id;
  const trackLyricsRef = useRef(track?.lyrics);

  useEffect(() => {
    trackLyricsRef.current = track?.lyrics;
  }, [track?.lyrics]);

  useEffect(() => {
    updateTrackLyricsRef.current = updateTrackLyrics;
  }, [updateTrackLyrics]);

  useEffect(() => {
    let active = true;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    Promise.resolve().then(() => {
      if (active) setIsLoading(false);
    });
    void Promise.resolve()
      .then(async () => {
        if (!trackId) {
          if (active) {
            setLyrics(null);
            setError(null);
          }
          return;
        }
        if (active) {
          setLyrics(trackLyricsRef.current ?? null);
          setError(null);
        }
        const cachedLyrics = await readCachedLyrics(trackId);
        if (!active || !cachedLyrics) return;
        setLyrics(cachedLyrics);
        if (!trackLyricsRef.current) {
          updateTrackLyricsRef.current(trackId, cachedLyrics);
        }
      })
      .catch((reason) => {
        if (active && (reason as Error)?.name !== 'AbortError') {
          reportClientError('persistence', 'lyrics-cache-read', reason);
          setError('No se pudieron leer las lyrics guardadas localmente.');
        }
      });

    return () => {
      active = false;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
    };
  }, [trackId]);

  const saveLyrics = useCallback(
    async (nextLyrics: LyricsDocument | undefined) => {
      if (!track) return;
      setError(null);
      if (nextLyrics) {
        await writeCachedLyrics(track.id, nextLyrics);
      } else {
        await deleteCachedLyrics(track.id);
      }
      setLyrics(nextLyrics ?? null);
      updateTrackLyricsRef.current(track.id, nextLyrics);
    },
    [track]
  );

  const saveLyricsWithError = useCallback(
    async (nextLyrics: LyricsDocument | undefined) => {
      try {
        await saveLyrics(nextLyrics);
      } catch (reason) {
        reportClientError('persistence', 'lyrics-cache-write', reason);
        setError('No se pudieron guardar las lyrics localmente.');
        throw reason;
      }
    },
    [saveLyrics]
  );

  const searchAutomatically = useCallback(async () => {
    if (!track) return null;
    requestControllerRef.current?.abort();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      let result: LyricsDocument | null;
      try {
        result = await fetchAutomaticLyrics(track, controller.signal);
      } catch (reason) {
        if ((reason as Error)?.name !== 'AbortError') {
          reportClientError('external-provider', 'lyrics-provider-search', reason);
          setError('No se pudo consultar LRCLIB. Revisa tu conexión e inténtalo de nuevo.');
        }
        return null;
      }

      if (controller.signal.aborted) return null;
      if (!result) {
        setError('No se encontraron lyrics para esta canción.');
        return null;
      }
      try {
        await saveLyricsWithError(result);
      } catch {
        return null;
      }
      return result;
    } finally {
      if (requestControllerRef.current === controller) {
        requestControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [saveLyricsWithError, track]);

  const cancelSearch = useCallback(() => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    setIsLoading(false);
  }, []);

  return {
    lyrics,
    isLoading,
    error,
    saveLyrics: saveLyricsWithError,
    searchAutomatically,
    cancelSearch,
  };
};
