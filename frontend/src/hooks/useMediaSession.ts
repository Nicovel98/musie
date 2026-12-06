import { useEffect } from 'react';
import { reportClientError } from '../services/errorReporter';
import { usePlayerStore } from '../store/usePlayerStore';

const transportActions = [
  'play',
  'pause',
  'nexttrack',
  'previoustrack',
] as const satisfies readonly MediaSessionAction[];

type TransportAction = (typeof transportActions)[number];

const isUnsupportedActionError = (error: unknown) =>
  typeof DOMException !== 'undefined' &&
  error instanceof DOMException &&
  error.name === 'NotSupportedError';

export const useMediaSession = () => {
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const session = navigator.mediaSession;
    if (!session) return;

    const handlers: Record<TransportAction, MediaSessionActionHandler> = {
      play: () => {
        const player = usePlayerStore.getState();
        if (!player.isPlaying) player.togglePlay();
      },
      pause: () => {
        const player = usePlayerStore.getState();
        if (player.isPlaying) player.togglePlay();
      },
      nexttrack: () => usePlayerStore.getState().playNextTrack(),
      previoustrack: () => usePlayerStore.getState().playPreviousTrack(),
    };
    const registeredActions: TransportAction[] = [];

    for (const action of transportActions) {
      try {
        session.setActionHandler(action, handlers[action]);
        registeredActions.push(action);
      } catch (error) {
        if (!isUnsupportedActionError(error)) {
          reportClientError('audio', 'media-session-action-registration', error);
        }
      }
    }

    return () => {
      for (const action of registeredActions) {
        session.setActionHandler(action, null);
      }
      session.metadata = null;
      session.playbackState = 'none';
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const session = navigator.mediaSession;
    if (!session) return;
    try {
      session.metadata =
        currentTrack && typeof MediaMetadata !== 'undefined'
          ? new MediaMetadata({
              title: currentTrack.title,
              artist: currentTrack.artist,
              album: currentTrack.album,
              artwork: currentTrack.coverUrl ? [{ src: currentTrack.coverUrl }] : [],
            })
          : null;
      session.playbackState = currentTrack ? (isPlaying ? 'playing' : 'paused') : 'none';
    } catch (error) {
      reportClientError('audio', 'media-session-metadata-update', error);
    }
  }, [currentTrack, isPlaying]);
};
