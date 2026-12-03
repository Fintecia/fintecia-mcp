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

const DEFAULT_FREQUENCY_HOURS = 24;

/** Lee la config de auto-descarga de las env vars. Off si no está seteada. */
export function readAutoDownloadConfig(
  env: Record<string, string | undefined> = process.env,
): AutoDownloadConfig {
  const raw = env.FINTECIA_AUTO_DOWNLOAD;
  const enabled = raw === "1" || raw === "true";
  const freq = parseInt(env.FINTECIA_AUTO_DOWNLOAD_INTERVAL_HOURS ?? "", 10);
  const frequencyHours =
    Number.isInteger(freq) && freq > 0 ? freq : DEFAULT_FREQUENCY_HOURS;
  return { enabled, frequencyHours };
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

  return { stop: () => clearIntervalFn(timer) };
}
