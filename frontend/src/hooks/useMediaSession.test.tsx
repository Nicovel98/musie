/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../types/track';
import { usePlayerStore } from '../store/usePlayerStore';
import { useMediaSession } from './useMediaSession';

vi.mock('../services/errorReporter', () => ({ reportClientError: vi.fn() }));

const originalMediaSessionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
const originalMediaMetadata = globalThis.MediaMetadata;

const createTrack = (): Track => ({
  id: 'track-1',
  title: 'Local song',
  artist: 'Local artist',
  album: 'Local album',
  coverUrl: 'data:image/png;base64,cover',
  audioUrl: '',
});

const createSession = () => {
  const session = {
    metadata: null as MediaMetadata | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setActionHandler: vi.fn(),
  };
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: session,
  });
  return session;
};

afterEach(() => {
  if (originalMediaSessionDescriptor) {
    Object.defineProperty(navigator, 'mediaSession', originalMediaSessionDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'mediaSession');
  }
  Object.defineProperty(globalThis, 'MediaMetadata', {
    configurable: true,
    value: originalMediaMetadata,
  });
  usePlayerStore.setState({
    currentTrack: null,
    isPlaying: false,
  });
  vi.restoreAllMocks();
});

describe('useMediaSession', () => {
  it('publishes the current track and playback state and clears handlers on unmount', () => {
    class MockMediaMetadata {
      readonly init: MediaMetadataInit;

      constructor(init: MediaMetadataInit) {
        this.init = init;
      }
    }
    Object.defineProperty(globalThis, 'MediaMetadata', {
      configurable: true,
      value: MockMediaMetadata,
    });
    const session = createSession();
    usePlayerStore.setState({ currentTrack: createTrack(), isPlaying: true });

    const { unmount } = renderHook(() => useMediaSession());

    expect(session.metadata).toMatchObject({
      init: {
        title: 'Local song',
        artist: 'Local artist',
        album: 'Local album',
      },
    });
    expect(session.playbackState).toBe('playing');
    expect(session.setActionHandler).toHaveBeenCalledWith('nexttrack', expect.any(Function));

    unmount();

    expect(session.setActionHandler).toHaveBeenCalledWith('nexttrack', null);
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
  });

  it('maps system transport actions to the player store', () => {
    const session = createSession();
    const playNextTrack = vi.fn();
    usePlayerStore.setState({ playNextTrack });
    renderHook(() => useMediaSession());

    const nextHandler = session.setActionHandler.mock.calls.find(
      (call) => call[0] === 'nexttrack'
    )?.[1] as MediaSessionActionHandler;

    act(() => nextHandler({ action: 'nexttrack' }));
    expect(playNextTrack).toHaveBeenCalledOnce();
  });

  it('does nothing when Media Session is unavailable', () => {
    Reflect.deleteProperty(navigator, 'mediaSession');

    expect(() => renderHook(() => useMediaSession())).not.toThrow();
  });
});
