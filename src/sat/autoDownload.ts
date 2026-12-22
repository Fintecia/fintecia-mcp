/**
 * Descarga local automática (pre-fetch) opt-in (mcp #21).
 *
 * Off por defecto: el usuario la activa explícitamente (env var) y puede
 * desactivarla. Cuando está activa, un scheduler dispara la descarga
 * periódicamente para que los CFDI queden listos localmente. La e-firma nunca
 * sale de la máquina (el trigger reusa el flujo existente de descarga).
 */

export interface AutoDownloadConfig {
  enabled: boolean;
  /** Frecuencia en horas (default 24). */
  frequencyHours: number;
}

export interface AutoDownloadLoop {
  stop(): void;
}

export interface StartAutoDownloadOptions {
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  onError?: (err: unknown) => void;
}

/**
 * Arranca el loop de auto-descarga. Devuelve `null` si está desactivada; si no,
 * un handle con `stop()`. El `trigger` (la descarga) se ejecuta en cada tick;
 * un fallo se reporta vía `onError` sin detener el loop.
 */
export function startAutoDownload(
  config: AutoDownloadConfig,
  trigger: () => Promise<void>,
  opts: StartAutoDownloadOptions = {},
): AutoDownloadLoop | null {
  if (!config.enabled) {
    return null;
  }
  const setIntervalFn = opts.setIntervalFn ?? setInterval;
  const clearIntervalFn = opts.clearIntervalFn ?? clearInterval;
  const intervalMs = config.frequencyHours * 60 * 60 * 1000;

  const timer = setIntervalFn(() => {
    void trigger().catch((err) => opts.onError?.(err));
  }, intervalMs);

  // Fuego inmediato al habilitar (issue #86): descarga en ese momento, no
  // recién tras el primer tick del intervalo.
  void trigger().catch((err) => opts.onError?.(err));

  return { stop: () => clearIntervalFn(timer) };
}
