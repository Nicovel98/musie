import { useState } from 'react';
import type { DragEvent } from 'react';
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import type { PlaylistCollection } from '../types/playlist';
import type { Track } from '../types/track';
import { IconButton, Modal } from './UIPrimitives';

export type PlaylistModalRequest =
  | { type: 'create'; seedTrackId: string | null; initialTrackIds: string[] }
  | { type: 'edit'; playlist: PlaylistCollection };

interface PlaylistCollectionModalProps {
  request: PlaylistModalRequest;
  libraryTracks: Track[];
  queueTracks: Track[];
  onClose: () => void;
  onCreate: (playlist: Omit<PlaylistCollection, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdate: (playlistId: string, playlist: Partial<Omit<PlaylistCollection, 'id'>>) => void;
  onMoveTrack: (playlistId: string, trackId: string, direction: 'up' | 'down') => void;
}

export const PlaylistCollectionModal = ({
  request,
  libraryTracks,
  queueTracks,
  onClose,
  onCreate,
  onUpdate,
  onMoveTrack,
}: PlaylistCollectionModalProps) => {
  const isEditing = request.type === 'edit';
  const editingPlaylistId = isEditing ? request.playlist.id : null;
  const playlistSeedTrackId = request.type === 'create' ? request.seedTrackId : null;
  const [playlistName, setPlaylistName] = useState(isEditing ? request.playlist.name : '');
  const [playlistDescription, setPlaylistDescription] = useState(
    isEditing ? request.playlist.description : ''
  );
  const [playlistTrackIds, setPlaylistTrackIds] = useState(
    isEditing ? request.playlist.trackIds : request.initialTrackIds
  );
  const [draggedPlaylistTrackId, setDraggedPlaylistTrackId] = useState<string | null>(null);
  const [dropTargetTrackId, setDropTargetTrackId] = useState<string | null>(null);

  const handlePlaylistDragStart = (event: DragEvent<HTMLLabelElement>, trackId: string) => {
    if (!editingPlaylistId || !playlistTrackIds.includes(trackId)) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', trackId);
    setDraggedPlaylistTrackId(trackId);
  };

  const handlePlaylistDrop = (event: DragEvent<HTMLLabelElement>, targetTrackId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const sourceTrackId = draggedPlaylistTrackId ?? event.dataTransfer.getData('text/plain');
    const sourceIndex = playlistTrackIds.indexOf(sourceTrackId);
    const targetIndex = playlistTrackIds.indexOf(targetTrackId);

    if (!editingPlaylistId || sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
      setDraggedPlaylistTrackId(null);
      setDropTargetTrackId(null);
      return;
    }

    const nextTrackIds = [...playlistTrackIds];
    const [draggedTrackId] = nextTrackIds.splice(sourceIndex, 1);
    nextTrackIds.splice(targetIndex, 0, draggedTrackId);
    setPlaylistTrackIds(nextTrackIds);
    onUpdate(editingPlaylistId, { trackIds: nextTrackIds });
    setDraggedPlaylistTrackId(null);
    setDropTargetTrackId(null);
  };

  const savePlaylist = () => {
    const name = playlistName.trim();
    if (!name) return;

    const description = playlistDescription.trim();
    const selectedTracks = playlistTrackIds
      .map((trackId) => libraryTracks.find((track) => track.id === trackId))
      .filter((track): track is Track => Boolean(track));
    const coverUrl = selectedTracks[0]?.coverUrl ?? queueTracks[0]?.coverUrl ?? '';

    if (editingPlaylistId) {
      onUpdate(editingPlaylistId, {
        name,
        description,
        coverUrl,
        trackIds: playlistTrackIds,
      });
    } else {
      onCreate({ name, description, coverUrl, trackIds: playlistTrackIds });
    }
    onClose();
  };

  return (
    <Modal
      titleId="playlist-dialog-title"
      onClose={onClose}
      backdropClassName="items-start"
      panelClassName="max-w-lg p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[var(--text-muted)]">
            Colección reutilizable
          </p>
          <h3
            id="playlist-dialog-title"
            className="mt-1 text-xl font-black text-[var(--text-main)]"
          >
            {isEditing ? 'Editar playlist' : 'Crear playlist'}
          </h3>
        </div>
        <IconButton
          label="Cerrar"
          onClick={onClose}
          className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
        >
          <X size={18} />
        </IconButton>
      </div>
      <div className="mt-5 grid gap-3">
        <input
          autoFocus
          value={playlistName}
          onChange={(event) => setPlaylistName(event.target.value)}
          placeholder="Nombre de la playlist"
          className="rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent-primary)]"
        />
        <textarea
          value={playlistDescription}
          onChange={(event) => setPlaylistDescription(event.target.value)}
          placeholder="Descripción opcional"
          rows={3}
          className="resize-none rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent-primary)]"
        />
        <p className="text-xs text-[var(--text-muted)]">
          {isEditing
            ? 'Los cambios solo afectan esta playlist guardada, no la cola que estás escuchando.'
            : playlistSeedTrackId
              ? 'La canción seleccionada se añadirá a la nueva playlist. Crear la playlist no cambiará lo que estás escuchando.'
              : `Se guardarán las ${playlistTrackIds.length} canciones de la cola actual. Crear la playlist no cambiará lo que estás escuchando.`}
        </p>
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[var(--text-muted)]">
            Canciones · {playlistTrackIds.length}
          </p>
          {isEditing && playlistTrackIds.length > 1 && (
            <p className="mt-1 text-[10px] text-[var(--text-muted)]">
              Arrastra las canciones seleccionadas para cambiar su orden.
            </p>
          )}
          <div className="mt-2 max-h-52 space-y-1 overflow-y-auto rounded-2xl border border-[var(--glass-border)] p-2">
            {libraryTracks.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                No hay canciones disponibles.
              </p>
            ) : (
              libraryTracks.map((track) => {
                const selected = playlistTrackIds.includes(track.id);
                const selectedIndex = playlistTrackIds.indexOf(track.id);
                return (
                  <label
                    key={track.id}
                    draggable={Boolean(isEditing && selected)}
                    onDragStart={(event) => handlePlaylistDragStart(event, track.id)}
                    onDragOver={(event) => {
                      if (!draggedPlaylistTrackId || !selected) return;
                      event.preventDefault();
                      setDropTargetTrackId(track.id);
                    }}
                    onDrop={(event) => handlePlaylistDrop(event, track.id)}
                    onDragEnd={() => {
                      setDraggedPlaylistTrackId(null);
                      setDropTargetTrackId(null);
                    }}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-2 py-2 transition-colors hover:bg-[var(--bg-elevated)] ${
                      dropTargetTrackId === track.id
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-elevated)]'
                        : 'border-transparent'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() =>
                        setPlaylistTrackIds((ids) =>
                          selected ? ids.filter((id) => id !== track.id) : [...ids, track.id]
                        )
                      }
                      className="accent-[var(--accent-primary)]"
                    />
                    {selected && isEditing && (
                      <span className="flex items-center gap-1" title="Reordenar canción">
                        <span
                          aria-hidden="true"
                          className="min-w-4 text-center text-[10px] font-black text-[var(--text-muted)]"
                        >
                          {selectedIndex + 1}
                        </span>
                        <GripVertical
                          aria-hidden="true"
                          size={13}
                          className="text-[var(--text-muted)]"
                        />
                        <button
                          type="button"
                          disabled={selectedIndex === 0}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (request.type !== 'edit') return;
                            onMoveTrack(request.playlist.id, track.id, 'up');
                            setPlaylistTrackIds((ids) => {
                              const next = [...ids];
                              [next[selectedIndex - 1], next[selectedIndex]] = [
                                next[selectedIndex],
                                next[selectedIndex - 1],
                              ];
                              return next;
                            });
                          }}
                          aria-label={`Move ${track.title} up`}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-main)] hover:text-[var(--text-main)] disabled:invisible"
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={selectedIndex === playlistTrackIds.length - 1}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (request.type !== 'edit') return;
                            onMoveTrack(request.playlist.id, track.id, 'down');
                            setPlaylistTrackIds((ids) => {
                              const next = [...ids];
                              [next[selectedIndex], next[selectedIndex + 1]] = [
                                next[selectedIndex + 1],
                                next[selectedIndex],
                              ];
                              return next;
                            });
                          }}
                          aria-label={`Move ${track.title} down`}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-main)] hover:text-[var(--text-main)] disabled:invisible"
                        >
                          <ChevronDown size={13} />
                        </button>
                      </span>
                    )}
                    <img
                      src={track.coverUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-8 w-8 rounded-lg object-cover"
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-main)]">
                      {track.title}
                    </span>
                    <span className="max-w-24 truncate text-[10px] text-[var(--text-muted)]">
                      {track.artist}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full border border-[var(--glass-border)] px-4 py-2 text-xs font-black text-[var(--text-muted)]"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={savePlaylist}
          disabled={!playlistName.trim()}
          className="rounded-full bg-[var(--accent-primary)] px-4 py-2 text-xs font-black text-[var(--bg-main)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isEditing ? 'Guardar cambios' : 'Guardar playlist'}
        </button>
      </div>
    </Modal>
  );
};
