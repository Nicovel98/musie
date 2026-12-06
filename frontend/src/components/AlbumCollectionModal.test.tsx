/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../types/track';
import { AlbumCollectionModal } from './AlbumCollectionModal';

const tracks: Track[] = [
  {
    id: 'track-1',
    title: 'First track',
    artist: 'First artist',
    coverUrl: '/first.jpg',
    audioUrl: '/first.mp3',
  },
  {
    id: 'track-2',
    title: 'Second track',
    artist: 'Second artist',
    coverUrl: '/second.jpg',
    audioUrl: '/second.mp3',
  },
];

describe('AlbumCollectionModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('creates an album with trimmed values and tracks in selection order', () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();
    render(<AlbumCollectionModal tracks={tracks} onCreate={onCreate} onClose={onClose} />);

    const saveButton = screen.getByRole('button', { name: 'Guardar álbum' });
    expect(saveButton.getAttribute('disabled')).not.toBeNull();

    fireEvent.change(screen.getByPlaceholderText('Nombre del álbum'), {
      target: { value: '  My album  ' },
    });
    expect(saveButton.getAttribute('disabled')).not.toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Second track/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /First track/ }));
    fireEvent.click(saveButton);

    expect(onCreate).toHaveBeenCalledWith({
      name: 'My album',
      artist: 'Second artist',
      coverUrl: '/second.jpg',
      trackIds: ['track-2', 'track-1'],
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
