/**
 * Auto-update del binario standalone (issue #112).
 *
 * Fire-and-forget al arranque (TTL 1/día), solo en el binario compilado: si el
 * release más reciente de GitHub es más nuevo que el instalado, descarga el
 * asset de su plataforma, verifica su sha256 (digest publicado por GitHub) y lo
 * reemplaza atómicamente. No se reinicia solo (v1): avisa por stderr y el
 * próximo arranque usa la versión nueva. Best-effort: nunca tira ni bloquea el
 * arranque.
 *
 * Integridad no negociable (S2): si el sha256 no coincide, se descarta y queda
 * el binario actual. Opt-out: FINTECIA_UPDATE_CHECK=off|0.
 */

import { chmodSync, realpathSync, renameSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isNewerVersion } from "./updateCheck.js";
import { resolveVersion } from "./version.js";

const RELEASES_URL =
  "https://api.github.com/repos/Fintecia/fintecia-mcp/releases/latest";
const FETCH_TIMEOUT_MS = 5000;
const DOWNLOAD_TIMEOUT_MS = 300_000; // ~120 MB en conexiones lentas
const TTL_MS = 24 * 60 * 60 * 1000;

export interface ReleaseAsset {
  name: string;
  url: string;
  sha256: string;
}

export interface ReleaseInfo {
  version: string;
  assets: ReleaseAsset[];
}

/** Descarga y valida el release más reciente de GitHub (versión + assets + digest). */
export async function fetchReleaseInfo(
  fetchFn: typeof fetch = fetch,
): Promise<ReleaseInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchFn(RELEASES_URL, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "fintecia-mcp" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: unknown;
      assets?: Array<{
        name?: unknown;
        browser_download_url?: unknown;
        digest?: unknown;
      }>;
    };
    const version =
      typeof data.tag_name === "string" ? data.tag_name.replace(/^v/, "") : null;
    const assets = Array.isArray(data.assets)
      ? data.assets
        .map((a) => ({
          name: typeof a.name === "string" ? a.name : "",
          url: typeof a.browser_download_url === "string" ? a.browser_download_url : "",
          sha256:
              typeof a.digest === "string" ? a.digest.replace(/^sha256:/, "") : "",
        }))
        .filter(
          (a): a is ReleaseAsset =>
            a.name.length > 0 && a.url.startsWith("https://") && a.sha256.length === 64,
        )
      : [];
    if (!version || assets.length === 0) return null;
    return { version, assets };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Nombre del asset del binario para la plataforma actual, o null si no hay build. */
export function platformAssetName(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | null {
  if (platform === "linux" && arch === "x64") return "fintecia-mcp-linux-x64";
  if (platform === "win32" && arch === "x64") return "fintecia-mcp-windows-x64.exe";
  return null;
}

/**
 * Ruta del binario en ejecución (realpath para resolver symlinks). Solo
 * reemplaza el binario fintecia, nunca el runtime (bun/node) en dev.
 */
export function selfExecutablePath(): string | null {
  try {
    const p = process.execPath;
    if (!p) return null;
    const real = realpathSync(p);
    if (!/fintecia-mcp/.test(real)) return null;
    return real;
  } catch {
    return null;
  }
}

/** sha256 de un buffer (hex). */
export function sha256Buf(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** Descarga un asset binario (timeout más holgado que el tarball de la webapp). */
export async function downloadBinary(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<Buffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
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

/**
 * Renombra atómicamente `tmp` sobre `target`. En POSIX `rename` sobre un
 * ejecutable en ejecución es atómico (el proceso sigue con su inode). En
 * Windows el `.exe` en ejecución no se puede pisar pero sí renombrar: se mueve
 * a `.old`, se escribe el nuevo y se limpia el `.old` best-effort.
 */
export function swapBinary(
  tmp: string,
  target: string,
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform === "win32") {
    const old = `${target}.old`;
    try {
      renameSync(target, old);
    } catch {
      // target inexistente o no renombrable: intenta el rename directo abajo.
    }
    renameSync(tmp, target);
    try {
      rmSync(old, { force: true });
    } catch {
      // el .old puede quedar bloqueado; se limpia en el próximo arranque.
    }
  } else {
    renameSync(tmp, target);
  }
}

/** Escribe `bytes` a un temp en el mismo dir de `target` y lo renombra encima. */
export function installBinary(bytes: Buffer, target: string): void {
  const dir = dirname(target);
  const tmp = join(dir, `.${basename(target)}.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(tmp, bytes, { mode: 0o755 });
  try {
    chmodSync(tmp, 0o755);
    swapBinary(tmp, target);
  } finally {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // best-effort; si el rename ya lo movió, no queda nada que borrar.
    }
  }
}

export interface SelfUpdateDeps {
  fetchRelease: () => Promise<ReleaseInfo | null>;
  getInstalledVersion: () => string | null;
  assetName: () => string | null;
  download: (url: string) => Promise<Buffer | null>;
  hash: (buf: Buffer) => string;
  executablePath: () => string | null;
  swap: (bytes: Buffer, target: string) => void;
  notify: (message: string) => void;
  readLastCheck: () => number | null;
  writeLastCheck: (ts: number) => void;
  now: () => number;
}

function lastCheckFile(): string {
  return join(homedir(), ".fintecia", "binary-update-check");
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
    mkdirSync(join(homedir(), ".fintecia"), { recursive: true });
    writeFileSync(lastCheckFile(), String(ts), { mode: 0o600 });
  } catch {
    // best-effort; un fallo solo re-checkea en el próximo arranque.
  }
}

function isUpdateCheckDisabled(): boolean {
  const v = process.env.FINTECIA_UPDATE_CHECK;
  return v === "off" || v === "0";
}

const defaultDeps: SelfUpdateDeps = {
  fetchRelease: () => fetchReleaseInfo(),
  getInstalledVersion: () => resolveVersion(),
  assetName: () => platformAssetName(),
  download: (url) => downloadBinary(url),
  hash: (buf) => sha256Buf(buf),
  executablePath: () => selfExecutablePath(),
  swap: (bytes, target) => installBinary(bytes, target),
  notify: (message) => console.error(message),
  readLastCheck: defaultReadLastCheck,
  writeLastCheck: defaultWriteLastCheck,
  now: () => Date.now(),
};

/**
 * Chequea y aplica una auto-actualización del binario. No tira ni bloquea.
 * Devuelve true si instaló una versión nueva (solo para tests/observabilidad).
 */
export async function selfUpdateBinary(
  deps: Partial<SelfUpdateDeps> = {},
): Promise<boolean> {
  if (isUpdateCheckDisabled()) return false;

  const resolved: SelfUpdateDeps = { ...defaultDeps, ...deps };
  const nowMs = resolved.now();

  const last = resolved.readLastCheck();
  if (last !== null && nowMs - last < TTL_MS) return false;
  resolved.writeLastCheck(nowMs);

  const installed = resolved.getInstalledVersion();
  if (!installed) return false;

  let release: ReleaseInfo | null;
  try {
    release = await resolved.fetchRelease();
  } catch {
    release = null;
  }
  if (!release) return false;

  if (!isNewerVersion(installed, release.version)) return false;

  const assetName = resolved.assetName();
  if (!assetName) return false;
  const asset = release.assets.find((a) => a.name === assetName);
  if (!asset) return false;

  const target = resolved.executablePath();
  if (!target) return false;

  const bytes = await resolved.download(asset.url);
  if (!bytes) return false;

  // Integridad no negociable (S2): descartar si el hash no coincide.
  if (resolved.hash(bytes) !== asset.sha256) return false;

  try {
    resolved.swap(bytes, target);
  } catch {
    return false;
  }

  resolved.notify(
    `fintecia actualizado a v${release.version}; reiniciá para aplicar la versión nueva.`,
  );
  return true;
}
