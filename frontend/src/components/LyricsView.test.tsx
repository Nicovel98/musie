/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryDatabase } from '../store/libraryDatabase';
import { LyricsView } from './LyricsView';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('LyricsView catalog loading', () => {
  it('loads lyric-bearing tracks from IndexedDB', async () => {
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    const getTracksWithLyrics = vi.spyOn(libraryDatabase, 'getTracksWithLyrics').mockResolvedValue([
      {
        id: 'saved-lyrics',
        title: 'Saved lyrics',
        artist: 'Local artist',
        coverUrl: '',
        audioUrl: '',
        lyrics: {
          version: 1,
          source: 'manual',
          format: 'plain',
          lines: [{ text: 'Lyrics text' }],
          updatedAt: 1,
        },
      },
    ]);

    render(<LyricsView />);

    expect(await screen.findByRole('button', { name: /Saved lyrics/ })).toBeTruthy();
    expect(getTracksWithLyrics).toHaveBeenCalledOnce();
  });
});
