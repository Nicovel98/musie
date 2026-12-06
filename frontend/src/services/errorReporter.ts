export type ErrorCategory = 'storage' | 'audio' | 'external-provider' | 'persistence';

export type ErrorContext =
  | 'cover-optimization'
  | 'external-audio-load'
  | 'library-import'
  | 'library-migration'
  | 'library-page'
  | 'library-update'
  | 'persistent-storage-request'
  | 'storage-health-inspection'
  | 'player-state-persist'
  | 'lyrics-cache-read'
  | 'lyrics-cache-write'
  | 'lyrics-provider-search'
  | 'cover-provider-search'
  | 'cover-provider-download'
  | 'audio-element-error'
  | 'audio-graph-setup'
  | 'playback-load'
  | 'playback-start'
  | 'media-session-action-registration'
  | 'media-session-metadata-update';

export interface ClientErrorEvent {
  category: ErrorCategory;
  context: ErrorContext;
  timestamp: string;
  errorType: string;
}

const SAFE_DOM_EXCEPTION_NAMES = new Set([
  'AbortError',
  'DataCloneError',
  'InvalidStateError',
  'NotAllowedError',
  'NotFoundError',
  'QuotaExceededError',
  'SecurityError',
  'TimeoutError',
]);

const getSafeErrorType = (error: unknown) => {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return SAFE_DOM_EXCEPTION_NAMES.has(error.name) ? `DOMException:${error.name}` : 'DOMException';
  }
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof Error) return 'Error';
  return 'Unknown';
};

export const reportClientError = (
  category: ErrorCategory,
  context: ErrorContext,
  error: unknown
): ClientErrorEvent => {
  const event: ClientErrorEvent = {
    category,
    context,
    timestamp: new Date().toISOString(),
    errorType: getSafeErrorType(error),
  };

  console.error('[musie:error]', event);
  return event;
};
