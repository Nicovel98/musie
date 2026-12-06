/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryDatabase } from '../store/libraryDatabase';
import { usePlayerStore } from '../store/usePlayerStore';
import { markLibraryCatalogUncompacted } from '../store/playerPersistence';
import { createLibraryBackup, serializeLibraryBackup } from '../utils/libraryBackup';
import { SettingsView } from './SettingsView';

const originalStorageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  markLibraryCatalogUncompacted();
  if (originalStorageDescriptor) {
    Object.defineProperty(navigator, 'storage', originalStorageDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'storage');
  }
});

describe('SettingsView storage controls', () => {
  it('requests persistent storage only after the user activates the button', async () => {
    const persist = vi.fn().mockResolvedValue(false);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 1024, quota: 4096 }),
        persisted: vi.fn().mockResolvedValue(false),
        persist,
      },
    });

    render(
      <SettingsView
        selectedDarkTheme="quantum"
        selectedLightTheme="light"
        setDarkTheme={vi.fn()}
        setLightTheme={vi.fn()}
        themeAffectsAudioUi
        setThemeAffectsAudioUi={vi.fn()}
      />
    );

    const requestButton = await screen.findByRole('button', {
      name: 'Solicitar almacenamiento persistente',
    });
    expect(persist).not.toHaveBeenCalled();

    fireEvent.click(requestButton);

    await waitFor(() => {
      expect(persist).toHaveBeenCalledOnce();
    });
    expect(
      await screen.findByText(/El navegador no concedió almacenamiento persistente/)
    ).toBeTruthy();
  });

  it('exports the complete IndexedDB catalog instead of the in-memory page', async () => {
    const getAllTracks = vi.spyOn(libraryDatabase, 'getAllTracks').mockResolvedValue([
      {
        id: 'database-track',
        title: 'Database track',
        artist: 'Artist',
        coverUrl: '',
        audioUrl: '',
      },
    ]);
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:backup'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <SettingsView
        selectedDarkTheme="quantum"
        selectedLightTheme="light"
        setDarkTheme={vi.fn()}
        setLightTheme={vi.fn()}
        themeAffectsAudioUi
        setThemeAffectsAudioUi={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Descargar respaldo' }));

    await screen.findByText(
      'Respaldo creado. Los archivos de audio locales deben importarse de nuevo.'
    );
    expect(getAllTracks).toHaveBeenCalledOnce();
  });

  it('restores into IndexedDB and keeps only one metadata page in the store', async () => {
    const libraryTracks = Array.from({ length: 150 }, (_, index) => ({
      id: `restore-${index}`,
      title: `Restore ${index}`,
      artist: 'Backup artist',
      coverUrl: '',
      audioUrl: '',
      source: 'remote' as const,
    }));
    const state = usePlayerStore.getState();
    const backup = serializeLibraryBackup(
      createLibraryBackup({
        libraryTracks,
        playlistTracks: [],
        favoriteTrackIds: ['restore-0'],
        albums: [],
        playlists: [],
        volume: 0.5,
        eqBands: state.eqBands,
        eqPreset: state.eqPreset,
        eqEnabled: true,
        shuffleEnabled: false,
        repeatMode: 'off',
      })
    );
    const file = new File([backup], 'restore.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => backup });
    const migrateLegacyData = vi.spyOn(libraryDatabase, 'migrateLegacyData').mockResolvedValue({
      alreadyComplete: false,
      trackCount: libraryTracks.length,
      audioCount: 0,
      collectionCount: 0,
      sourceSignature: 'restore',
      missingAudioTrackIds: [],
      legacyAudioCompacted: false,
    });
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(true);
    vi.spyOn(libraryDatabase, 'getTrackIds').mockResolvedValue(
      libraryTracks.map((track) => track.id)
    );
    vi.spyOn(libraryDatabase, 'getTrackPage').mockResolvedValue({
      tracks: libraryTracks.slice(-100),
      nextCursor: null,
    });
    const setState = vi.spyOn(usePlayerStore, 'setState').mockImplementation(() => {});
    const { container } = render(
      <SettingsView
        selectedDarkTheme="quantum"
        selectedLightTheme="light"
        setDarkTheme={vi.fn()}
        setLightTheme={vi.fn()}
        themeAffectsAudioUi
        setThemeAffectsAudioUi={vi.fn()}
      />
    );
    const importInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(importInput).not.toBeNull();
    fireEvent.change(importInput!, { target: { files: [file] } });

    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: /^Restaurar$/ }));

    expect(
      await screen.findByText(
        'Respaldo restaurado. Los archivos de audio locales deben volver a importarse.'
      )
    ).toBeTruthy();
    expect(migrateLegacyData).toHaveBeenCalledOnce();
    expect(setState).toHaveBeenCalledWith(
      expect.objectContaining({
        libraryTracks: libraryTracks.slice(-100),
        libraryTrackIds: libraryTracks.map((track) => track.id),
        favoriteTrackIds: ['restore-0'],
      })
    );
  });

  it('keeps the complete backup metadata in memory when IndexedDB is unavailable', async () => {
    const libraryTracks = Array.from({ length: 3 }, (_, index) => ({
      id: `offline-${index}`,
      title: `Offline ${index}`,
      artist: 'Backup artist',
      coverUrl: '',
      audioUrl: '',
      source: 'remote' as const,
    }));
    const state = usePlayerStore.getState();
    const backup = serializeLibraryBackup(
      createLibraryBackup({
        libraryTracks,
        playlistTracks: [],
        favoriteTrackIds: [],
        albums: [],
        playlists: [],
        volume: 0.5,
        eqBands: state.eqBands,
        eqPreset: state.eqPreset,
        eqEnabled: true,
        shuffleEnabled: false,
        repeatMode: 'off',
      })
    );
    const file = new File([backup], 'offline-backup.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => backup });
    vi.spyOn(libraryDatabase, 'isSupported').mockReturnValue(false);
    const migrateLegacyData = vi.spyOn(libraryDatabase, 'migrateLegacyData');
    const setState = vi.spyOn(usePlayerStore, 'setState').mockImplementation(() => {});
    const { container } = render(
      <SettingsView
        selectedDarkTheme="quantum"
        selectedLightTheme="light"
        setDarkTheme={vi.fn()}
        setLightTheme={vi.fn()}
        themeAffectsAudioUi
        setThemeAffectsAudioUi={vi.fn()}
      />
    );
    const importInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(importInput).not.toBeNull();
    fireEvent.change(importInput!, { target: { files: [file] } });

    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: /^Restaurar$/ }));

    expect(
      await screen.findByText(
        'Respaldo restaurado. Los archivos de audio locales deben volver a importarse.'
      )
    ).toBeTruthy();
    expect(migrateLegacyData).not.toHaveBeenCalled();
    expect(setState).toHaveBeenCalledWith(
      expect.objectContaining({
        libraryTracks: expect.arrayContaining(
          libraryTracks.map((track) =>
            expect.objectContaining({ id: track.id, title: track.title })
          )
        ),
        libraryTrackIds: libraryTracks.map((track) => track.id),
      })
    );
  });
});
