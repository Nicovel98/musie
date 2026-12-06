import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Layers3, Sparkles, Upload } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { libraryDatabase } from '../store/libraryDatabase';
import {
  MAX_CACHED_LIBRARY_TRACKS,
  markLibraryCatalogCompacted,
  markLibraryCatalogUncompacted,
} from '../store/playerPersistence';
import { reportClientError } from '../services/errorReporter';
import {
  inspectStorageHealth,
  requestPersistentStorage,
  type StorageHealth,
} from '../services/storageHealth';
import {
  createLibraryBackup,
  parseLibraryBackup,
  serializeLibraryBackup,
} from '../utils/libraryBackup';

type DarkTheme = 'quantum' | 'classic';
type LightTheme = 'light' | 'light-quantum';

interface SettingsViewProps {
  selectedDarkTheme: DarkTheme;
  selectedLightTheme: LightTheme;
  setDarkTheme: (theme: DarkTheme) => void;
  setLightTheme: (theme: LightTheme) => void;
  themeAffectsAudioUi: boolean;
  setThemeAffectsAudioUi: (value: boolean) => void;
}

type ThemeOption<T extends string> = {
  id: T;
  name: string;
  description: string;
  hex: string;
  gradient: string;
  isDefault?: boolean;
};

const orderThemes = <T extends string>(themes: ThemeOption<T>[], activeId: T) => {
  const getPriority = (option: ThemeOption<T>) => {
    if (option.isDefault) return 0;
    if (option.id === activeId) return 1;
    return 2;
  };

  return [...themes].sort((a, b) => getPriority(a) - getPriority(b));
};

const formatStorageBytes = (bytes: number | null) => {
  if (bytes === null) return 'No disponible';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const darkThemes: ThemeOption<DarkTheme>[] = [
  {
    id: 'quantum',
    name: 'Verde Azulado Cuántico',
    description: 'Fresco, técnico y acuático.',
    hex: '#041f2a #00c2a8 #00e5ff #3a506b #e6fffb',
    gradient:
      'linear-gradient(135deg, rgba(0,194,168,0.95) 0%, rgba(0,229,255,0.88) 38%, rgba(58,80,107,0.96) 100%)',
  },
  {
    id: 'classic',
    name: 'Azul Clásico',
    description: 'El azul original con contraste sereno.',
    hex: '#15173D #7dd3fc #a78bfa #06b6d4 #f5f7fb',
    gradient:
      'linear-gradient(135deg, rgba(125,211,252,0.96) 0%, rgba(167,139,250,0.9) 52%, rgba(6,182,212,0.9) 100%)',
    isDefault: true,
  },
];

const lightThemes: ThemeOption<LightTheme>[] = [
  {
    id: 'light',
    name: 'Light Clásico Paper',
    description: 'Basado en Azul Clásico, con acabado papel y contraste suave.',
    hex: '#f4f6fb #11152b #59647a #7dd3fc #a78bfa',
    gradient:
      'linear-gradient(135deg, rgba(250,251,255,0.98) 0%, rgba(236,239,250,0.96) 44%, rgba(167,139,250,0.22) 100%)',
    isDefault: true,
  },
  {
    id: 'light-quantum',
    name: 'Light Cuántico Paper',
    description: 'Inspirado en Verde Azulado Cuántico, ahora con un tono más oscuro.',
    hex: '#dceeed #051b22 #204a51 #00c2a8 #00e5ff',
    gradient:
      'linear-gradient(135deg, rgba(228,244,241,0.98) 0%, rgba(210,235,231,0.96) 46%, rgba(0,229,255,0.24) 100%)',
  },
];

const ThemeCard = ({
  option,
  selected,
  onSelect,
}: {
  option: {
    id: DarkTheme | LightTheme;
    name: string;
    description: string;
    hex: string;
    gradient: string;
    isDefault?: boolean;
  };
  selected: boolean;
  onSelect: () => void;
}) => (
  <button
    onClick={onSelect}
    className={`group relative overflow-hidden rounded-[28px] border p-4 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_50px_rgba(0,0,0,0.24)] ${
      selected
        ? 'border-[var(--accent-primary)] bg-[var(--glass-bg)] shadow-[var(--glass-shadow)]'
        : 'border-[var(--glass-border)] bg-[var(--glass-bg)]'
    }`}
  >
    <div
      className="h-28 rounded-[22px] border border-white/10 shadow-inner"
      style={{ backgroundImage: option.gradient }}
    >
      <div className="flex h-full items-start justify-between p-3">
        <span className="rounded-full border border-white/20 bg-black/20 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.28em] text-white/90 backdrop-blur-sm">
          {selected ? 'Activo' : 'Tema'}
        </span>
        {selected ? (
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-white/90 text-black shadow-lg backdrop-blur-sm">
            <Check size={16} />
          </span>
        ) : null}
      </div>
    </div>

    <div className="mt-4 space-y-2">
      <div className="flex items-center gap-2">
        <Layers3 size={16} className="text-[var(--accent-primary)]" />
        <h2 className="text-lg font-black tracking-tight text-[var(--text-main)]">{option.name}</h2>
        {option.isDefault ? (
          <span className="rounded-full border border-[var(--accent-secondary)]/45 bg-[var(--accent-secondary)]/12 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-[var(--tab-active-text)]">
            Predeterminado
          </span>
        ) : null}
      </div>
      <p className="text-sm text-[var(--text-muted)]">{option.description}</p>
      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[var(--text-muted)]">
        {option.hex}
      </p>
    </div>
  </button>
);

export const SettingsView = ({
  selectedDarkTheme,
  selectedLightTheme,
  setDarkTheme,
  setLightTheme,
  themeAffectsAudioUi,
  setThemeAffectsAudioUi,
}: SettingsViewProps) => {
  const orderedDarkThemes = orderThemes(darkThemes, selectedDarkTheme);
  const orderedLightThemes = orderThemes(lightThemes, selectedLightTheme);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [storageHealth, setStorageHealth] = useState<StorageHealth | null>(null);
  const [storageLoading, setStorageLoading] = useState(true);
  const [storageRequesting, setStorageRequesting] = useState(false);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  const refreshStorageHealth = useCallback(async () => {
    setStorageLoading(true);
    setStorageError(null);
    try {
      setStorageHealth(await inspectStorageHealth());
    } catch (error) {
      reportClientError('persistence', 'storage-health-inspection', error);
      setStorageHealth(null);
      setStorageError('No se pudo consultar el almacenamiento del navegador.');
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void inspectStorageHealth()
      .then((health) => {
        if (active) setStorageHealth(health);
      })
      .catch((error: unknown) => {
        if (!active) return;
        reportClientError('persistence', 'storage-health-inspection', error);
        setStorageHealth(null);
        setStorageError('No se pudo consultar el almacenamiento del navegador.');
      })
      .finally(() => {
        if (active) setStorageLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handlePersistentStorageRequest = async () => {
    setStorageRequesting(true);
    setStorageMessage(null);
    setStorageError(null);
    try {
      const result = await requestPersistentStorage();
      setStorageMessage(
        result === 'granted'
          ? 'El navegador concedió almacenamiento persistente.'
          : result === 'denied'
            ? 'El navegador no concedió almacenamiento persistente; los datos siguen sujetos a sus políticas de almacenamiento.'
            : 'Este navegador no permite solicitar almacenamiento persistente.'
      );
      await refreshStorageHealth();
    } catch (error) {
      reportClientError('persistence', 'persistent-storage-request', error);
      setStorageError('No se pudo solicitar almacenamiento persistente.');
    } finally {
      setStorageRequesting(false);
    }
  };

  const exportLibraryBackup = async () => {
    try {
      const state = usePlayerStore.getState();
      const libraryTracks = libraryDatabase.isSupported()
        ? await libraryDatabase.getAllTracks()
        : state.libraryTracks;
      const backup = createLibraryBackup({ ...state, libraryTracks });
      const blob = new Blob([serializeLibraryBackup(backup)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `musie-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupError(null);
      setBackupStatus('Respaldo creado. Los archivos de audio locales deben importarse de nuevo.');
    } catch (error) {
      reportClientError('persistence', 'library-migration', error);
      setBackupStatus(null);
      setBackupError('No se pudo crear el respaldo.');
    }
  };

  const prepareLibraryImport = async (file: File) => {
    setBackupStatus(null);
    setBackupError(null);

    if (file.size > 10 * 1024 * 1024) {
      setBackupError('El respaldo supera el límite permitido de 10 MB.');
      return;
    }

    try {
      parseLibraryBackup(await file.text());
      setPendingImportFile(file);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'No se pudo leer el respaldo.');
    }
  };

  const confirmLibraryImport = async () => {
    if (!pendingImportFile) return;

    try {
      const backup = parseLibraryBackup(await pendingImportFile.text());
      let libraryTracks = backup.libraryTracks;
      let libraryTrackIds = backup.libraryTracks.map((track) => track.id);
      if (libraryDatabase.isSupported()) {
        const migration = await libraryDatabase.migrateLegacyData({
          tracks: backup.libraryTracks,
          audioFiles: {},
          collections: [
            ...backup.albums.map((value) => ({ type: 'album' as const, value })),
            ...backup.playlists.map((value) => ({ type: 'playlist' as const, value })),
          ],
        });
        libraryTrackIds = await libraryDatabase.getTrackIds();
        if (libraryTrackIds.length !== migration.trackCount) {
          throw new Error('The restored library ID index failed verification.');
        }
        const firstPage = await libraryDatabase.getTrackPage({
          limit: Math.min(MAX_CACHED_LIBRARY_TRACKS, Math.max(1, libraryTrackIds.length)),
          sort: 'recent',
        });
        if (firstPage.tracks.length !== Math.min(MAX_CACHED_LIBRARY_TRACKS, migration.trackCount)) {
          throw new Error('The restored library page failed verification.');
        }
        libraryTracks = firstPage.tracks;
        markLibraryCatalogCompacted();
      } else {
        markLibraryCatalogUncompacted();
      }
      usePlayerStore.setState({
        libraryTracks,
        libraryTrackIds,
        playlistTracks: backup.playlistTracks,
        favoriteTrackIds: backup.favoriteTrackIds,
        albums: backup.albums,
        playlists: backup.playlists,
        volume: backup.volume,
        eqBands: backup.eqBands,
        eqPreset: backup.eqPreset,
        eqEnabled: backup.eqEnabled,
        shuffleEnabled: backup.shuffleEnabled,
        repeatMode: backup.repeatMode,
      });
      setPendingImportFile(null);
      setBackupError(null);
      setBackupStatus(
        'Respaldo restaurado. Los archivos de audio locales deben volver a importarse.'
      );
      if (importInputRef.current) importInputRef.current.value = '';
    } catch (error) {
      reportClientError('persistence', 'library-migration', error);
      setBackupError(error instanceof Error ? error.message : 'No se pudo restaurar el respaldo.');
    }
  };
  return (
    <div className="h-full overflow-y-auto custom-scrollbar px-4 py-5 md:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-8">
        <header className="space-y-2">
          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.32em] text-[var(--text-muted)]">
            <Sparkles size={14} />
            <span>Preferences</span>
          </div>
          <h1 className="text-[clamp(1.5rem,4vw,2.4rem)] font-black tracking-tighter text-[var(--text-main)]">
            Personalización
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-[var(--text-muted)]">
            Ajusta la apariencia del reproductor y deja la experiencia visual lista para tu estilo.
          </p>
        </header>

        <section className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.32em] text-[var(--text-muted)]">
              <Sparkles size={14} />
              <span>Temas oscuros</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {orderedDarkThemes.map((option) => (
                <ThemeCard
                  key={option.id}
                  option={option}
                  selected={selectedDarkTheme === option.id}
                  onSelect={() => setDarkTheme(option.id)}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.32em] text-[var(--text-muted)]">
              <Sparkles size={14} />
              <span>Temas claros</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {orderedLightThemes.map((option) => (
                <ThemeCard
                  key={option.id}
                  option={option}
                  selected={selectedLightTheme === option.id}
                  onSelect={() => setLightTheme(option.id)}
                />
              ))}
            </div>
          </div>

          <div className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-4 shadow-[var(--glass-shadow)]">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-black uppercase tracking-[0.24em] text-[var(--text-muted)]">
                  Color dinámico en audio
                </p>
                <p className="text-sm text-[var(--text-main)]/90">
                  Si está activo, el tema colorea visualizer, barra de progreso y volumen.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={themeAffectsAudioUi}
                onClick={() => setThemeAffectsAudioUi(!themeAffectsAudioUi)}
                className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors duration-300 ${
                  themeAffectsAudioUi
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/25'
                    : 'border-[var(--glass-border)] bg-black/10'
                }`}
              >
                <span
                  className={`inline-block h-6 w-6 transform rounded-full bg-[var(--text-main)] shadow transition-transform duration-300 ${
                    themeAffectsAudioUi ? 'translate-x-7' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="storage-health-title"
          aria-busy={storageLoading || storageRequesting}
          className="space-y-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--glass-shadow)] backdrop-blur-xl"
        >
          <div className="space-y-1">
            <h2
              id="storage-health-title"
              className="text-xs font-black uppercase tracking-[0.28em] text-[var(--text-muted)]"
            >
              Almacenamiento del navegador
            </h2>
            <p className="max-w-2xl text-sm leading-6 text-[var(--text-main)]/90">
              El navegador administra el espacio disponible. La persistencia es opcional y no puede
              garantizarse en todos los dispositivos.
            </p>
          </div>

          {storageLoading ? (
            <p role="status" className="text-sm text-[var(--text-muted)]">
              Consultando almacenamiento…
            </p>
          ) : storageHealth?.status === 'available' ? (
            <div className="space-y-3">
              <p role="status" className="text-sm text-[var(--text-main)]">
                Uso aproximado: {formatStorageBytes(storageHealth.usageBytes)} de{' '}
                {formatStorageBytes(storageHealth.quotaBytes)}. Persistencia:{' '}
                {storageHealth.isPersistent === true
                  ? 'activa'
                  : storageHealth.isPersistent === false
                    ? 'no concedida'
                    : 'estado no disponible'}
                .
              </p>
              {storageHealth.canRequestPersistence && storageHealth.isPersistent !== true && (
                <button
                  type="button"
                  onClick={() => void handlePersistentStorageRequest()}
                  disabled={storageRequesting}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/12 px-4 py-2.5 text-sm font-black text-[var(--text-main)] transition hover:bg-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {storageRequesting ? 'Solicitando…' : 'Solicitar almacenamiento persistente'}
                </button>
              )}
            </div>
          ) : (
            <p role="status" className="text-sm text-[var(--text-muted)]">
              Este navegador no permite consultar el almacenamiento local. Musie seguirá
              funcionando, pero el navegador puede administrar o eliminar esos datos.
            </p>
          )}

          {storageMessage && (
            <p role="status" className="text-sm font-semibold text-[var(--accent-primary)]">
              {storageMessage}
            </p>
          )}
          {storageError && (
            <p role="alert" className="text-sm font-semibold text-red-400">
              {storageError}
            </p>
          )}
        </section>

        <section className="space-y-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--glass-shadow)] backdrop-blur-xl">
          <div className="space-y-1">
            <p className="text-xs font-black uppercase tracking-[0.28em] text-[var(--text-muted)]">
              Respaldo local
            </p>
            <p className="max-w-2xl text-sm leading-6 text-[var(--text-main)]/90">
              Exporta la biblioteca, favoritos, playlists, álbumes y preferencias. Los archivos de
              audio locales y las portadas incrustadas no se incluyen.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={exportLibraryBackup}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/12 px-4 py-2.5 text-sm font-black text-[var(--text-main)] transition hover:bg-[var(--accent-primary)]/20"
            >
              <Download size={17} />
              Descargar respaldo
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--glass-border)] px-4 py-2.5 text-sm font-black text-[var(--text-main)] transition hover:bg-[var(--bg-elevated)]"
            >
              <Upload size={17} />
              Restaurar respaldo
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void prepareLibraryImport(file);
              }}
            />
          </div>

          {pendingImportFile && (
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="backup-import-confirm-title"
              className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4"
            >
              <p
                id="backup-import-confirm-title"
                className="text-sm font-black text-[var(--text-main)]"
              >
                Restaurar «{pendingImportFile.name}»
              </p>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Esta acción reemplazará la biblioteca y las playlists actuales.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingImportFile(null);
                    if (importInputRef.current) importInputRef.current.value = '';
                  }}
                  className="rounded-full border border-[var(--glass-border)] px-3 py-2 text-sm font-bold text-[var(--text-main)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void confirmLibraryImport()}
                  className="rounded-full bg-[var(--accent-primary)] px-3 py-2 text-sm font-black text-[var(--bg-main)]"
                >
                  Restaurar
                </button>
              </div>
            </div>
          )}

          {backupStatus && (
            <p role="status" className="text-sm font-semibold text-[var(--accent-primary)]">
              {backupStatus}
            </p>
          )}
          {backupError && (
            <p role="alert" className="text-sm font-semibold text-red-400">
              {backupError}
            </p>
          )}
        </section>

        <section className="rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--glass-shadow)] backdrop-blur-xl">
          <h3 className="text-sm font-black uppercase tracking-[0.28em] text-[var(--text-muted)]">
            Siguiente paso
          </h3>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-main)]/90">
            El selector ya queda listo para conectar más presets, guardar preferencias por usuario o
            agregar una vista de edición avanzada después.
          </p>
        </section>
      </div>
    </div>
  );
};
