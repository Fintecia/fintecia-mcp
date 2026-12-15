/**
 * Config persistente del MCP (usuario) — `~/.fintecia/config.json`.
 *
 * Guarda ajustes actualizables en runtime (auto-descarga, etc.) que deben
 * sobrevivir reinicios del proceso. Se lee/escribe como JSON plano. La ausencia
 * de un campo usa defaults; un archivo corrupto se trata como vacío (defaults).
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";

const CONFIG_DIR = join(os.homedir(), ".fintecia");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

const DEFAULT_FREQUENCY_HOURS = 24;

/** Settings de auto-descarga: frecuencia global + lista de RFC habilitados. */
export interface AutoDownloadSettings {
  frequencyHours: number;
  /** RFC (normalizados a mayúsculas) con la descarga automática activa. */
  enabledRfcs: string[];
}

/** Lee el config completo (objeto plano). Archivo ausente/corrupto → {}. */
export function readConfig(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Escribe el config completo (crea el directorio si falta). */
export function writeConfig(config: Record<string, unknown>): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

/** Normaliza el valor crudo de auto-descarga (puro, testeable). */
export function normalizeAutoDownloadSettings(raw: unknown): AutoDownloadSettings {
  const ad = (raw ?? {}) as Partial<AutoDownloadSettings>;
  return {
    frequencyHours:
      Number.isInteger(ad.frequencyHours) && (ad.frequencyHours as number) > 0
        ? (ad.frequencyHours as number)
        : DEFAULT_FREQUENCY_HOURS,
    enabledRfcs: Array.isArray(ad.enabledRfcs)
      ? ad.enabledRfcs.map((r) => String(r).trim().toUpperCase()).filter(Boolean)
      : [],
  };
}

/** Lee los settings de auto-descarga (defaults si está ausente). */
export function readAutoDownloadSettings(): AutoDownloadSettings {
  return normalizeAutoDownloadSettings(readConfig().autoDownload);
}

/** Persiste los settings de auto-descarga (merge con el resto del config). */
export function writeAutoDownloadSettings(settings: AutoDownloadSettings): void {
  writeConfig({ ...readConfig(), autoDownload: settings });
}

/** Activa/desactiva la auto-descarga para un RFC y devuelve los settings nuevos. */
export function setAutoDownloadEnabled(rfc: string, enabled: boolean): AutoDownloadSettings {
  const s = readAutoDownloadSettings();
  const normalized = String(rfc).trim().toUpperCase();
  if (!normalized) return s;
  const set = new Set(s.enabledRfcs);
  if (enabled) set.add(normalized);
  else set.delete(normalized);
  const next = { ...s, enabledRfcs: [...set] };
  writeAutoDownloadSettings(next);
  return next;
}

/** Setea la frecuencia (horas) global y devuelve los settings nuevos. */
export function setAutoDownloadFrequency(hours: number): AutoDownloadSettings {
  const s = readAutoDownloadSettings();
  const next = {
    ...s,
    frequencyHours: Number.isInteger(hours) && hours > 0 ? hours : DEFAULT_FREQUENCY_HOURS,
  };
  writeAutoDownloadSettings(next);
  return next;
}
