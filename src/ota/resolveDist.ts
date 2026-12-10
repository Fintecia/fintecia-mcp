/**
 * Resolución del directorio que sirve la webapp (Fase 2 OTA).
 *
 * Prioridad (S1, S3, S4):
 *   1. `FINTECIA_WEBAPP_DIST` (override de desarrollo) — siempre gana.
 *   2. Cache OTA (`~/.fintecia/webapp-ota/<v>/`), si `FINTECIA_OTA` no está off.
 *   3. Seed empaquetada (`bundledWebappDist()`).
 *
 * El fallback a seed es el comportamiento actual: si no hay red, o la descarga/
 * verificación falló, se sigue sirviendo la webapp embebida.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";
import { isNewerVersion } from "../updateCheck.js";

export function otaCacheDir(): string {
  return join(os.homedir(), ".fintecia", "webapp-ota");
}

/** `FINTECIA_OTA=off|0` desactiva el OTA (solo seed). */
export function isOtaEnabled(): boolean {
  const v = process.env.FINTECIA_OTA;
  return v !== "off" && v !== "0";
}

/**
 * Devuelve el directorio de la versión OTA más reciente con `index.html`, o
 * null si no hay cache válida. Las versiones se comparan numéricamente
 * (MAJOR.MINOR.PATCH) reusando `isNewerVersion`.
 */
export function latestOtaCache(
  baseDir: string = otaCacheDir(),
  isDir: (p: string) => boolean = (p) => existsSync(p),
  listDirs: (d: string) => string[] = (d) => readdirSync(d, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name),
): string | null {
  let best: string | null = null;
  let bestDir: string | null = null;
  let dirs: string[];
  try {
    dirs = listDirs(baseDir);
  } catch {
    return null;
  }
  for (const name of dirs) {
    // Solo dirs con nombre de versión semver (evita basura en el dir).
    if (!/^\d+\.\d+\.\d+$/.test(name)) continue;
    const dir = join(baseDir, name);
    if (!isDir(join(dir, "index.html"))) continue;
    if (best === null || isNewerVersion(best, name)) {
      best = name;
      bestDir = dir;
    }
  }
  return bestDir;
}

/**
 * Resuelve el directorio a servir. `seedDist` es el fallback (seed empaquetada);
 * `FINTECIA_WEBAPP_DIST` siempre tiene prioridad. El OTA se respeta solo si
 * está habilitado y hay una cache con `index.html`.
 */
export function resolveWebappDist(seedDist: string): string {
  const override = process.env.FINTECIA_WEBAPP_DIST;
  if (override) return override;
  if (isOtaEnabled()) {
    const cached = latestOtaCache();
    if (cached) return cached;
  }
  return seedDist;
}
