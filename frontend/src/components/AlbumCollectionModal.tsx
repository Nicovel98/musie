import { useState } from 'react';
import { X } from 'lucide-react';
import {
  getLibraryTrackById,
  reportLibraryTrackBrowserError,
  useLibraryTrackBrowser,
} from '../hooks/useLibraryTrackBrowser';
import type { AlbumCollection } from '../types/album';
import type { Track } from '../types/track';
import { formatDuration } from '../utils/time';
import { IconButton, Modal, SearchField } from './UIPrimitives';

interface AlbumCollectionModalProps {
  tracks: Track[];
  onClose: () => void;
  onCreate: (album: Omit<AlbumCollection, 'id' | 'createdAt'>) => void;
}

export const AlbumCollectionModal = ({ tracks, onClose, onCreate }: AlbumCollectionModalProps) => {
  const [albumName, setAlbumName] = useState('');
  const [albumArtist, setAlbumArtist] = useState('');
  const [albumTrackIds, setAlbumTrackIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const trackBrowser = useLibraryTrackBrowser(tracks);

  const saveAlbum = async () => {
    const name = albumName.trim();
    if (!name || albumTrackIds.length === 0) return;
    setIsSaving(true);

    let firstTrack: Track | undefined;
    try {
      firstTrack = await getLibraryTrackById(albumTrackIds[0], [...trackBrowser.tracks, ...tracks]);
    } catch (error) {
      reportLibraryTrackBrowserError(error);
    }
    onCreate({
      name,
      artist: albumArtist.trim() || firstTrack?.artist || 'Artista desconocido',
      coverUrl: firstTrack?.coverUrl ?? '',
      trackIds: albumTrackIds,
    });
    onClose();
  };

  return (
    <Modal
      titleId="create-album-title"
      onClose={onClose}
      panelClassName="flex max-w-xl flex-col overflow-hidden"
    >
      <header className="flex items-center justify-between border-b border-[var(--glass-border)] p-5">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[var(--text-muted)]">
            Colección local
          </p>
          <h3 id="create-album-title" className="text-xl font-black text-[var(--text-main)]">
            Crear álbum
          </h3>
        </div>
        <IconButton
          label="Cerrar"
          onClick={onClose}
          className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
        >
          <X size={18} />
        </IconButton>
      </header>
      <div className="min-h-0 overflow-y-auto p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={albumName}
            onChange={(event) => setAlbumName(event.target.value)}
            placeholder="Nombre del álbum"
            className="rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent-primary)]"
          />
          <input
            value={albumArtist}
            onChange={(event) => setAlbumArtist(event.target.value)}
            placeholder="Artista (opcional)"
            className="rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent-primary)]"
          />
        </div>
        <p className="mt-5 text-xs font-black uppercase tracking-[0.2em] text-[var(--text-muted)]">
          Añadir canciones en orden
        </p>
        <SearchField
          value={trackBrowser.query}
          onChange={(event) => trackBrowser.setQuery(event.target.value)}
          placeholder="Título o artista"
          label="Buscar canciones"
          className="mt-3 flex items-center gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-elevated)] px-3 py-2"
          inputClassName="w-full bg-transparent text-xs font-semibold text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]"
        />
        <div aria-busy={trackBrowser.isLoading} className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {trackBrowser.isLoading ? (
            <p role="status" className="py-6 text-center text-xs text-[var(--text-muted)]">
              Cargando canciones…
            </p>
          ) : trackBrowser.failed ? (
            <p role="alert" className="py-6 text-center text-xs text-red-400">
              No se pudieron cargar las canciones de la biblioteca.
            </p>
          ) : trackBrowser.tracks.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              {trackBrowser.query
                ? 'No hay canciones que coincidan con la búsqueda.'
                : 'No hay canciones disponibles.'}
            </p>
          ) : (
            trackBrowser.tracks.map((track) => {
              const selected = albumTrackIds.includes(track.id);
              return (
                <label
                  key={track.id}
                  className="flex cursor-pointer items-center gap-3 rounded-2xl border border-[var(--glass-border)] p-2"
                >
                  <input
                    type="checkbox"
                    aria-label={`Add ${track.title} to album`}
                    checked={selected}
                    onChange={() =>
                      setAlbumTrackIds((ids) =>
                        selected ? ids.filter((id) => id !== track.id) : [...ids, track.id]
                      )
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  <img
                    src={track.coverUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-9 w-9 rounded-lg object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-main)]">
                    {track.title}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {formatDuration(track.durationSeconds)}
                  </span>
                </label>
              );
            })
          )}
        </div>
        <p role="status" className="mt-2 text-center text-[10px] text-[var(--text-muted)]">
          Página {trackBrowser.pageIndex + 1}
          {trackBrowser.pageCount ? ` de ${trackBrowser.pageCount}` : ''}
        </p>
        {(trackBrowser.hasPreviousPage || trackBrowser.hasNextPage) && (
          <nav aria-label="Paginación de canciones" className="mt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={trackBrowser.previousPage}
              disabled={!trackBrowser.hasPreviousPage}
              className="rounded-full border border-[var(--glass-border)] px-3 py-2 text-[10px] font-bold text-[var(--text-main)] disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              type="button"
              onClick={trackBrowser.nextPage}
              disabled={!trackBrowser.hasNextPage || trackBrowser.isLoading}
              className="rounded-full border border-[var(--glass-border)] px-3 py-2 text-[10px] font-bold text-[var(--text-main)] disabled:opacity-40"
            >
              Siguiente
            </button>
          </nav>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-[var(--glass-border)] p-4">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-4 py-2 text-xs font-bold text-[var(--text-muted)]"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={saveAlbum}
          disabled={!albumName.trim() || albumTrackIds.length === 0 || isSaving}
          className="rounded-full bg-[var(--accent-primary)] px-4 py-2 text-xs font-black text-[var(--bg-main)] disabled:opacity-40"
        >
          {isSaving ? 'Guardando…' : 'Guardar álbum'}
        </button>
      </footer>
    </Modal>
  );
};
