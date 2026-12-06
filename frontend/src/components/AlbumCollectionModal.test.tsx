/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryDatabase } from '../store/libraryDatabase';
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
    vi.restoreAllMocks();
  });

  it('creates an album with trimmed values and tracks in selection order', async () => {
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

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith({
        name: 'My album',
        artist: 'Second artist',
        coverUrl: '/second.jpg',
        trackIds: ['track-2', 'track-1'],
      });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('paginates track selection without losing selections from earlier pages', async () => {
    const manyTracks = Array.from({ length: 105 }, (_, index) => ({
      ...tracks[0],
      id: `track-${index + 1}`,
      title: `Track ${index + 1}`,
    }));
    const onCreate = vi.fn();
    render(<AlbumCollectionModal tracks={manyTracks} onCreate={onCreate} onClose={vi.fn()} />);

    expect(screen.getAllByRole('checkbox')).toHaveLength(100);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Track 1 to album' }));
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Track 101 to album' }));
    fireEvent.change(screen.getByPlaceholderText('Nombre del álbum'), {
      target: { value: 'Paged album' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar álbum' }));

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith({
        name: 'Paged album',
        artist: 'First artist',
        coverUrl: '/first.jpg',
        trackIds: ['track-1', 'track-101'],
      });
    });
  });

  it('loads collection modal pages from IndexedDB with continuation cursors', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      ...tracks[0],
      id: `page-${index + 1}`,
      title: `Page track ${index + 1}`,
    }));
    const nextTrack = { ...tracks[1], id: 'page-101', title: 'Page track 101' };
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    const getTrackPage = vi
      .spyOn(libraryDatabase, 'getTrackPage')
      .mockResolvedValueOnce({ tracks: firstPage, nextCursor: 'next-page-cursor' })
      .mockResolvedValueOnce({ tracks: [nextTrack], nextCursor: null });
    const getTracksByIds = vi
      .spyOn(libraryDatabase, 'getTracksByIds')
      .mockResolvedValue([firstPage[0]]);
    const onCreate = vi.fn();
    render(<AlbumCollectionModal tracks={[]} onCreate={onCreate} onClose={vi.fn()} />);

    await screen.findByRole('checkbox', { name: 'Add Page track 1 to album' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Page track 1 to album' }));
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Page track 101 to album' }));
    fireEvent.change(screen.getByPlaceholderText('Nombre del álbum'), {
      target: { value: 'Indexed album' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar álbum' }));

    await waitFor(() => {
      expect(getTrackPage).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ cursor: 'next-page-cursor' })
      );
      expect(getTracksByIds).toHaveBeenCalledWith(['page-1']);
      expect(onCreate).toHaveBeenCalledWith({
        name: 'Indexed album',
        artist: 'First artist',
        coverUrl: '/first.jpg',
        trackIds: ['page-1', 'page-101'],
      });
    });
  });
});
