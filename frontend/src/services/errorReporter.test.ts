import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportClientError } from './errorReporter';

describe('reportClientError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports safe technical metadata without the original error message', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('private file path and token should not be logged');

    const event = reportClientError('audio', 'external-audio-load', error);

    expect(event).toMatchObject({
      category: 'audio',
      context: 'external-audio-load',
      errorType: 'Error',
    });
    expect(Number.isNaN(Date.parse(event.timestamp))).toBe(false);
    expect(consoleError).toHaveBeenCalledWith('[musie:error]', event);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(error.message);
  });

  it('keeps only allowlisted DOM exception names', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const knownError = reportClientError(
      'persistence',
      'player-state-persist',
      new DOMException('private details', 'QuotaExceededError')
    );
    const customError = reportClientError(
      'storage',
      'library-import',
      new DOMException('private details', 'PrivateName')
    );

    expect(knownError.errorType).toBe('DOMException:QuotaExceededError');
    expect(customError.errorType).toBe('DOMException');
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('private details');
  });
});
