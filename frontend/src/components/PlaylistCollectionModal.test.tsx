/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaylistCollection } from '../types/playlist';
import type { Track } from '../types/track';
import { PlaylistCollectionModal } from './PlaylistCollectionModal';

const tracks: Track[] = [
  {
    id: 'track-1',
    title: 'First track',
    artist: 'Artist',
    coverUrl: '/first.jpg',
    audioUrl: '/first.mp3',
  },
  {
    id: 'track-2',
    title: 'Second track',
    artist: 'Artist',
    coverUrl: '/second.jpg',
    audioUrl: '/second.mp3',
  },
];

const playlist: PlaylistCollection = {
  id: 'playlist-1',
  name: 'Saved playlist',
  description: 'Original description',
  coverUrl: '/second.jpg',
  trackIds: ['track-1', 'track-2'],
  createdAt: 1,
  updatedAt: 1,
};

describe('PlaylistCollectionModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('creates a playlist from its selected tracks without changing the queue', () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();
    render(
      <PlaylistCollectionModal
        request={{ type: 'create', seedTrackId: 'track-2', initialTrackIds: ['track-2'] }}
        libraryTracks={tracks}
        queueTracks={tracks}
        onClose={onClose}
        onCreate={onCreate}
        onUpdate={vi.fn()}
        onMoveTrack={vi.fn()}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('Nombre de la playlist'), {
      target: { value: 'New playlist' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar playlist' }));

    expect(onCreate).toHaveBeenCalledWith({
      name: 'New playlist',
      description: '',
      coverUrl: '/second.jpg',
      trackIds: ['track-2'],
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('persists edited track order through the playlist callbacks', () => {
    const onMoveTrack = vi.fn();
    const onUpdate = vi.fn();
    render(
      <PlaylistCollectionModal
        request={{ type: 'edit', playlist }}
        libraryTracks={tracks}
        queueTracks={[]}
        onClose={vi.fn()}
        onCreate={vi.fn()}
        onUpdate={onUpdate}
        onMoveTrack={onMoveTrack}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move Second track up' }));
    expect(onMoveTrack).toHaveBeenCalledWith('playlist-1', 'track-2', 'up');

    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(onUpdate).toHaveBeenLastCalledWith('playlist-1', {
      name: 'Saved playlist',
      description: 'Original description',
      coverUrl: '/second.jpg',
      trackIds: ['track-2', 'track-1'],
    });
  });
});
