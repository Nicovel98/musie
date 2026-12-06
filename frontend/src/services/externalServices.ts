export interface ExternalRequest {
  signal: AbortSignal;
  dispose: () => void;
  timedOut: () => boolean;
}

export const createExternalRequest = (signal?: AbortSignal, timeoutMs = 8000): ExternalRequest => {
  const controller = new AbortController();
  let timedOut = false;

  const abortFromCaller = () => controller.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  if (signal?.aborted) controller.abort();

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      globalThis.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abortFromCaller);
    },
  };
};

export const fetchExternal = async (
  url: string,
  options: {
    signal?: AbortSignal;
    headers?: HeadersInit;
  } = {}
) => fetch(url, options);

export const isExternalRequestTimeout = (error: unknown) =>
  error instanceof DOMException && error.name === 'AbortError';
