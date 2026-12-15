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
import type { AutoDownloadConfig } from "./sat/autoDownload.js";

const CONFIG_DIR = join(os.homedir(), ".fintecia");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

const DEFAULT_AUTO_DOWNLOAD: AutoDownloadConfig = {
  enabled: false,
  frequencyHours: 24,
};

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

/** Normaliza el valor crudo de auto-descarga (puro, testeable): defaults + validación. */
export function normalizeAutoDownloadConfig(raw: unknown): AutoDownloadConfig {
  const ad = (raw ?? {}) as Partial<AutoDownloadConfig>;
  return {
    enabled: ad.enabled === true,
    frequencyHours:
      Number.isInteger(ad.frequencyHours) && (ad.frequencyHours as number) > 0
        ? (ad.frequencyHours as number)
        : DEFAULT_AUTO_DOWNLOAD.frequencyHours,
  };
}

/** Lee la config de auto-descarga (defaults si está ausente). */
export function readAutoDownloadConfig(): AutoDownloadConfig {
  return normalizeAutoDownloadConfig(readConfig().autoDownload);
}

/** Persiste la config de auto-descarga (merge con el resto del config). */
export function writeAutoDownloadConfig(ad: AutoDownloadConfig): void {
  writeConfig({ ...readConfig(), autoDownload: ad });
}
