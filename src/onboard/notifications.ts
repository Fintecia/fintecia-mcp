import { promises as fs } from "node:fs";
import { extractValidTo } from "../fiel/fiel.js";
import { listDownloadedZips } from "../fin/cfdiIndex.js";
import type { FielStore } from "../fiel/store.js";
import type { AutoDownloadSettings } from "../config.js";
import type { DownloadStatus } from "../sat/jobs.js";

/**
 * Notificaciones de la webapp (S7): expiración de e-firma/CSD (fecha `validTo`
 * del cert, 100% local) + estado de los procesos automáticos (auto-descarga) y
 * de la última sincronización (mtime del zip más reciente en downloads).
 *
 * Lógica pura sobre deps inyectables → testeable sin nodecfdi ni keychain.
 */

const EXPIRING_SOON_DAYS = 30;

export interface CredentialNotification {
  rfc: string;
  tipo: "fiel" | "csd";
  /** Fecha de vencimiento ISO-8601, o null si el cert no la expone. */
  validTo: string | null;
  expired: boolean;
  expiringSoon: boolean;
}

export interface NotificationsResult {
  credenciales: CredentialNotification[];
  autoDownload: AutoDownloadSettings;
  lastSyncAt: string | null;
  /** Estado/historial de descargas (issue #257). Null si no hay controlador. */
  downloadStatus: DownloadStatus | null;
}

export interface NotificationsDeps {
  store: Pick<FielStore, "list" | "load">;
  autoDownload: AutoDownloadSettings;
  downloadsDir: string;
  now?: () => Date;
  /** Estado/historial de descargas (inyectado por el server). */
  downloadStatus?: DownloadStatus | null;
}

function classify(validTo: string | null, now: Date): Pick<CredentialNotification, "expired" | "expiringSoon"> {
  if (!validTo) return { expired: false, expiringSoon: false };
  const expiry = new Date(validTo).getTime();
  if (Number.isNaN(expiry)) return { expired: false, expiringSoon: false };
  const msPerDay = 24 * 60 * 60 * 1000;
  const daysLeft = (expiry - now.getTime()) / msPerDay;
  return {
    expired: daysLeft <= 0,
    expiringSoon: daysLeft > 0 && daysLeft <= EXPIRING_SOON_DAYS,
  };
}

/** Mtime (ISO) del zip más reciente en `downloadsDir`; null si no hay. */
async function lastDownloadAt(downloadsDir: string): Promise<string | null> {
  let newest: number | null = null;
  for (const loc of await listDownloadedZips(downloadsDir)) {
    try {
      const stat = await fs.stat(loc.absPath);
      if (newest === null || stat.mtimeMs > newest) newest = stat.mtimeMs;
    } catch {
      // zip desaparecido entre el listado y el stat: se ignora.
    }
  }
  return newest === null ? null : new Date(newest).toISOString();
}

export async function buildNotifications(deps: NotificationsDeps): Promise<NotificationsResult> {
  const now = (deps.now ?? (() => new Date()))();
  const rfcs = await deps.store.list();

  const credenciales: CredentialNotification[] = [];
  for (const rfc of rfcs) {
    for (const tipo of ["fiel", "csd"] as const) {
      const cred = await deps.store.load(rfc, tipo);
      if (!cred) continue;
      const validTo = extractValidTo(cred.certPem);
      credenciales.push({ rfc, tipo, validTo, ...classify(validTo, now) });
    }
  }

  return {
    credenciales,
    autoDownload: deps.autoDownload,
    lastSyncAt: await lastDownloadAt(deps.downloadsDir),
    downloadStatus: deps.downloadStatus ?? null,
  };
}
