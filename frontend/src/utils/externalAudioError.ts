export const getExternalAudioErrorMessage = (error: unknown, timedOut = false) => {
  if (timedOut) {
    return 'No se pudo cargar el audio externo: la conexión tardó demasiado.';
  }

  if (!(error instanceof Error)) {
    return 'No se pudo cargar el audio externo. Verifica el enlace e inténtalo de nuevo.';
  }

  if (error.message === 'Unsupported external audio protocol') {
    return 'El enlace externo debe usar HTTP o HTTPS.';
  }
  if (error.message.startsWith('HTTP ')) {
    return `El servidor externo rechazó el audio (${error.message.replace('HTTP ', 'HTTP ')}).`;
  }
  if (error.message === 'External audio file is too large') {
    return 'El audio externo supera el límite permitido de 100 MB.';
  }
  if (error.message === 'External resource is not an audio file') {
    return 'El enlace externo no contiene un archivo de audio compatible.';
  }
  if (error.name === 'AbortError') {
    return 'La carga del audio externo fue cancelada.';
  }

  return 'No se pudo cargar el audio externo. Verifica el enlace e inténtalo de nuevo.';
};
