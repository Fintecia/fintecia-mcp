/**
 * Acciones de la auto-descarga (issue #257) — UN solo punto, compartido por el
 * tool `fintecia_auto_download` (agente) y el endpoint `/api/auto-download`
 * (webapp). Antes la orquestación (run-now/status/set-frequency/set-enabled/get)
 * estaba DUPLICADA y derivó: el tool leía `controller.getSettings()` y la
 * webapp `readAutoDownloadSettings()`.
 *
 * El controller es opcional (en la webapp puede no estar inicializado): `get`
 * y `status` toleran null; `run-now` lo exige.
 */

import {
  readAutoDownloadSettings,
  setAutoDownloadEnabled,
  setAutoDownloadFrequency,
  type AutoDownloadSettings,
} from "../config.js";
import type { AutoDownloadController } from "../handlers.js";
import type { DownloadStatus } from "./jobs.js";

export interface AutoDownloadActionInput {
  action?: "run-now" | "status";
  rfc?: string;
  enabled?: boolean;
  frequencyHours?: number;
}

export interface AutoDownloadActionResult {
  ok: boolean;
  error?: string;
  started?: boolean;
  status?: DownloadStatus | null;
  autoDownload?: AutoDownloadSettings;
}

export async function autoDownloadAction(
  controller: AutoDownloadController | null | undefined,
  input: AutoDownloadActionInput,
): Promise<AutoDownloadActionResult> {
  const status = (): DownloadStatus | null => controller?.getStatus() ?? null;

  if (input.action === "run-now") {
    if (!controller) {
      return { ok: false, error: "auto-descarga no disponible" };
    }
    await controller.runNow(input.rfc);
    return { ok: true, started: true, status: controller.getStatus() };
  }

  if (input.action === "status") {
    return { ok: true, status: status() };
  }

  if (input.rfc !== undefined && input.enabled !== undefined) {
    const settings = setAutoDownloadEnabled(String(input.rfc), input.enabled === true);
    controller?.apply(settings);
    return { ok: true, status: status(), autoDownload: settings };
  }

  if (input.frequencyHours !== undefined) {
    const settings = setAutoDownloadFrequency(Number(input.frequencyHours));
    controller?.apply(settings);
    return { ok: true, status: status(), autoDownload: settings };
  }

  // GET: settings (in-memory si hay controller; si no, el disco).
  return {
    ok: true,
    status: status(),
    autoDownload: controller?.getSettings() ?? readAutoDownloadSettings(),
  };
}
