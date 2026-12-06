import { describe, expect, it } from 'vitest';
import { getExternalAudioErrorMessage } from './externalAudioError';

describe('getExternalAudioErrorMessage', () => {
  it('reports a timeout before generic network failures', () => {
    expect(getExternalAudioErrorMessage(new DOMException('Aborted', 'AbortError'), true)).toContain(
      'tardó demasiado'
    );
  });

  it('reports unsupported protocols and oversized files', () => {
    expect(
      getExternalAudioErrorMessage(new Error('Unsupported external audio protocol'))
    ).toContain('HTTP o HTTPS');
    expect(getExternalAudioErrorMessage(new Error('External audio file is too large'))).toContain(
      '100 MB'
    );
  });

  it('reports HTTP and MIME failures', () => {
    expect(getExternalAudioErrorMessage(new Error('HTTP 404'))).toContain('HTTP 404');
    expect(
      getExternalAudioErrorMessage(new Error('External resource is not an audio file'))
    ).toContain('archivo de audio');
  });

  it('uses a safe fallback for unknown errors', () => {
    expect(getExternalAudioErrorMessage({ message: 'private details' })).toContain(
      'No se pudo cargar'
    );
  });
});
