/**
 * Descarga + verificación de integridad + extracción del tarball OTA (S2).
 *
 * El tarball se descarga, se verifica contra el `sha256` del manifest y se
 * extrae al directorio de versión. La extracción usa `tar` (disponible en
 * Linux/macOS y Windows 10+), vía un archivo temporal que se limpia siempre.
 */

import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";

const FETCH_TIMEOUT_MS = 15000;

/** Descarga el tarball crudo. Devuelve null si falla (best-effort). */
export async function downloadTarball(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<Buffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Extrae el tarball a `destDir` (contenido en la raíz del dir). El `execFile`
 * es inyectable para tests (evitar depender del `tar` real).
 */
export async function extractTarball(
  buf: Buffer,
  destDir: string,
  execFileFn: typeof execFile = execFile,
): Promise<void> {
  mkdirSync(destDir, { recursive: true });
  const tmp = join(os.tmpdir(), `fintecia-webapp-${Date.now()}-${Math.random().toString(36).slice(2)}.tar.gz`);
  writeFileSync(tmp, buf);
  try {
    await new Promise<void>((resolve, reject) => {
      execFileFn("tar", ["-xzf", tmp, "-C", destDir], (err) =>
        err ? reject(err) : resolve(),
      );
    });
  } finally {
    rmSync(tmp, { force: true });
  }
}
