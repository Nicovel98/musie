export type StorageHealth =
  | {
      status: 'available';
      usageBytes: number | null;
      quotaBytes: number | null;
      isPersistent: boolean | null;
      canRequestPersistence: boolean;
    }
  | { status: 'unsupported' };

export type PersistenceRequestResult = 'granted' | 'denied' | 'unsupported';

const normalizeBytes = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

export const inspectStorageHealth = async (): Promise<StorageHealth> => {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!storage || typeof storage.estimate !== 'function') return { status: 'unsupported' };

  const estimate = await storage.estimate();
  const isPersistent = typeof storage.persisted === 'function' ? await storage.persisted() : null;

  return {
    status: 'available',
    usageBytes: normalizeBytes(estimate.usage),
    quotaBytes: normalizeBytes(estimate.quota),
    isPersistent,
    canRequestPersistence: typeof storage.persist === 'function',
  };
};

export const requestPersistentStorage = async (): Promise<PersistenceRequestResult> => {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';

  return (await storage.persist()) ? 'granted' : 'denied';
};
