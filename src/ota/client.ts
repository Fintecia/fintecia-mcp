/**
 * Cliente OTA de la webapp (Fase 2): fire-and-forget, TTL 1/día.
 *
 * Al arrancar, si el OTA está habilitado, consulta el manifest y, cuando hay
 * una versión más nueva que la seed, descarga el tarball, verifica su sha256 y
 * lo extrae a `~/.fintecia/webapp-ota/<v>/` (S1, S2, S4). Nunca bloquea el
 * arranque ni tira: un fallo deja la seed como fallback (S3).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";
import { isNewerVersion } from "../updateCheck.js";
import { resolveWebappVersion } from "../version.js";
import { fetchWebappManifest, manifestUrl, type WebappManifest } from "./manifest.js";
import { downloadTarball, extractTarball, sha256 } from "./download.js";
import { isOtaEnabled, otaCacheDir } from "./resolveDist.js";

const TTL_MS = 24 * 60 * 60 * 1000;

/** Overridable para tests (sin red ni filesystem real). */
export interface WebappOtaDeps {
  fetchManifest: () => Promise<WebappManifest | null>;
  download: (url: string) => Promise<Buffer | null>;
  hash: (buf: Buffer) => string;
  extract: (buf: Buffer, destDir: string) => Promise<void>;
  getCurrentVersion: () => string | null;
  readLastCheck: () => number | null;
  writeLastCheck: (ts: number) => void;
  now: () => number;
}

function lastCheckFile(): string {
  return join(os.homedir(), ".fintecia", "webapp-ota-check");
}

function defaultReadLastCheck(): number | null {
  try {
    const raw = readFileSync(lastCheckFile(), "utf8").trim();
    const ts = Number.parseInt(raw, 10);
    return Number.isFinite(ts) ? ts : null;
  } catch {
    return null;
  }
}

function defaultWriteLastCheck(ts: number): void {
  try {
    mkdirSync(join(os.homedir(), ".fintecia"), { recursive: true });
    writeFileSync(lastCheckFile(), String(ts), { mode: 0o600 });
  } catch {
    // best-effort: un fallo solo re-checkea en el próximo arranque
  }
}

/** Directorio de una versión OTA (sanitiza la versión contra path traversal). */
export function versionDir(version: string): string {
  // La versión viene del manifest (no confiable); solo se acepta semver.
  const safe = /^\d+\.\d+\.\d+$/.test(version) ? version : "";
  return join(otaCacheDir(), safe);
}

const defaultDeps: WebappOtaDeps = {
  fetchManifest: () => fetchWebappManifest(manifestUrl()),
  download: (url) => downloadTarball(url),
  hash: (buf) => sha256(buf),
  extract: (buf, dir) => extractTarball(buf, dir),
  getCurrentVersion: () => resolveWebappVersion(),
  readLastCheck: defaultReadLastCheck,
  writeLastCheck: defaultWriteLastCheck,
  now: () => Date.now(),
};

/**
 * Chequea y aplica una actualización OTA si hay una versión más nueva. No
 * bloquea ni tira (fire-and-forget). Devuelve true si actualizó (solo para
 * tests/observabilidad).
 */
export async function checkForWebappOta(
  deps: Partial<WebappOtaDeps> = {},
): Promise<boolean> {
  if (!isOtaEnabled()) return false;

  const resolved: WebappOtaDeps = { ...defaultDeps, ...deps };
  const nowMs = resolved.now();

  const last = resolved.readLastCheck();
  if (last !== null && nowMs - last < TTL_MS) return false;

  // Persistir el timestamp up front: un fallo no re-intenta cada arranque.
  resolved.writeLastCheck(nowMs);

  const current = resolved.getCurrentVersion();
  if (!current) return false;

  let manifest: WebappManifest | null;
  try {
    manifest = await resolved.fetchManifest();
  } catch {
    manifest = null;
  }
  if (!manifest) return false;

  if (!isNewerVersion(current, manifest.version)) return false;

  const tarball = await resolved.download(manifest.url);
  if (!tarball) return false;

  // Integridad no negociable (S2): descartar si el hash no coincide.
  if (resolved.hash(tarball) !== manifest.sha256) return false;

  try {
    await resolved.extract(tarball, versionDir(manifest.version));
  } catch {
    return false;
  }

  return true;
}
