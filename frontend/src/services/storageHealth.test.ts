/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectStorageHealth, requestPersistentStorage } from './storageHealth';

const originalStorageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage');

const setStorage = (storage: Partial<StorageManager> | undefined) => {
  if (storage) {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: storage,
    });
  } else {
    Reflect.deleteProperty(navigator, 'storage');
  }
};

afterEach(() => {
  if (originalStorageDescriptor) {
    Object.defineProperty(navigator, 'storage', originalStorageDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'storage');
  }
  vi.restoreAllMocks();
});

describe('storage health', () => {
  it('reports the estimate and persistent-storage capability', async () => {
    setStorage({
      estimate: vi.fn().mockResolvedValue({ usage: 2048, quota: 8192 }),
      persisted: vi.fn().mockResolvedValue(true),
      persist: vi.fn(),
    });

    await expect(inspectStorageHealth()).resolves.toEqual({
      status: 'available',
      usageBytes: 2048,
      quotaBytes: 8192,
      isPersistent: true,
      canRequestPersistence: true,
    });
  });

  it('returns unsupported when storage estimates are unavailable', async () => {
    setStorage(undefined);

    await expect(inspectStorageHealth()).resolves.toEqual({ status: 'unsupported' });
  });

  it('preserves errors so the UI can report storage inspection failures', async () => {
    const failure = new Error('Storage access failed');
    setStorage({ estimate: vi.fn().mockRejectedValue(failure) });

    await expect(inspectStorageHealth()).rejects.toBe(failure);
  });

  it('distinguishes granted, denied, and unsupported persistence requests', async () => {
    const persist = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    setStorage({ persist });

    await expect(requestPersistentStorage()).resolves.toBe('granted');
    await expect(requestPersistentStorage()).resolves.toBe('denied');

    setStorage({});
    await expect(requestPersistentStorage()).resolves.toBe('unsupported');
  });
});
