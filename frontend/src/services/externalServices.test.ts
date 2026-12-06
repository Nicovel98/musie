import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExternalRequest } from './externalServices';

describe('createExternalRequest', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts after the configured timeout', () => {
    vi.useFakeTimers();
    const request = createExternalRequest(undefined, 100);

    expect(request.signal.aborted).toBe(false);
    vi.advanceTimersByTime(100);

    expect(request.signal.aborted).toBe(true);
    expect(request.timedOut()).toBe(true);
    request.dispose();
  });

  it('uses caller cancellation and exposes the correct signal', () => {
    const caller = new AbortController();
    const request = createExternalRequest(caller.signal);

    caller.abort();

    expect(request.signal.aborted).toBe(true);
    expect(request.timedOut()).toBe(false);
    request.dispose();
  });
});
