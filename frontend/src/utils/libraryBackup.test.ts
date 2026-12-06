import { describe, expect, it } from 'vitest';
import { createLibraryBackup, parseLibraryBackup, serializeLibraryBackup } from './libraryBackup';

describe('library backup', () => {
  const state = {
    libraryTracks: [
      {
        id: 'track-1',
        title: 'Track',
        artist: 'Artist',
        coverUrl: 'https://example.com/cover.jpg',
        audioUrl: 'https://example.com/audio.mp3',
        source: 'remote' as const,
      },
      {
        id: 'track-2',
        title: 'Local',
        artist: 'Artist',
        coverUrl: 'data:image/jpeg;base64,large',
        audioUrl: '',
        fileData: new Blob(['audio'], { type: 'audio/mpeg' }),
        source: 'local' as const,
      },
    ],
    playlistTracks: [],
    favoriteTrackIds: ['track-1', 'track-1'],
    albums: [],
    playlists: [
      {
        id: 'playlist-1',
        name: 'Playlist',
        description: '',
        coverUrl: '',
        trackIds: ['track-1'],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    volume: 400,
    eqBands: [],
    eqPreset: 'flat' as const,
    eqEnabled: true,
    shuffleEnabled: false,
    repeatMode: 'off' as const,
  };

  it('exports metadata and removes embedded cover data and audio blobs', () => {
    const backup = createLibraryBackup(state);
    const serialized = serializeLibraryBackup(backup);

    expect(serialized).not.toContain('data:image/');
    expect(serialized).not.toContain('large');
    expect(serialized).not.toContain('fileData');
    expect(backup.favoriteTrackIds).toEqual(['track-1']);
    expect(backup.volume).toBe(1);
  });

  it('rejects invalid JSON and unrelated formats', () => {
    expect(() => parseLibraryBackup('{')).toThrow('JSON válido');
    expect(() =>
      parseLibraryBackup(JSON.stringify({ format: 'other-backup', version: 1 }))
    ).toThrow('respaldo de Musie');
  });

  it('restores valid records and rejects malformed track records', () => {
    const backup = createLibraryBackup(state);
    backup.libraryTracks.push({
      id: '',
      title: '',
      artist: '',
      coverUrl: '',
      audioUrl: '',
    });

    const restored = parseLibraryBackup(serializeLibraryBackup(backup));
    expect(restored.libraryTracks).toHaveLength(2);
    expect(restored.playlists).toHaveLength(1);
  });
});
