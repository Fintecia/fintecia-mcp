/**
 * Trigger de auto-descarga (mcp #21) — lógica pura, sin nodecfdi (testeable).
 *
 * Lista las e-firmas locales y, para cada una con contraseña en el keyring,
 * invoca `runDownload` (inyectado) con el periodo reciente (emitidos +
 * recibidos). Sin sesión o sin e-firma no descarga (no quema una DescargaMasiva).
 */

import { InMemoryFielProvider } from "./fielProvider.js";
import { InMemoryJobStore } from "./jobs.js";
import type { FielProvider, FielMaterial } from "./fielProvider.js";
import type { JobStore, DownloadJob } from "./jobs.js";
import type { DownloadArgs } from "./parse.js";

/** Formatea una fecha como YYYY-MM-DD (UTC, mismo formato que `desde`/`hasta`). */
function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface AutoDownloadDeps {
  getAuthToken?: () => Promise<string | null>;
  listEfirmas?: () => Promise<Array<{ rfc: string; hasPassword: boolean }>>;
  fielProvider?: FielProvider;
  jobStore?: JobStore;
}

export type RunDownload = (
  job: DownloadJob,
  material: FielMaterial,
  args: DownloadArgs,
) => Promise<void>;

export interface AutoDownloadTriggerOptions {
  /** Ventana hacia atrás en días. Si se omite, descarga el ejercicio anterior
   *  inmediato (1-ene del año previo) hasta T-1 (issue #86). */
  daysBack?: number;
  /** Solo descarga estos RFC (filtro por config). Sin set, descarga todos. */
  enabledRfcs?: ReadonlySet<string>;
}

export function createAutoDownloadTrigger(
  deps: AutoDownloadDeps,
  runDownload: RunDownload,
  opts: AutoDownloadTriggerOptions = {},
): () => Promise<void> {
  const daysBack = opts.daysBack;
  const enabledRfcs = opts.enabledRfcs;
  return async () => {
    const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
    if (!idToken) return;

    const efirmas = await (deps.listEfirmas?.() ?? Promise.resolve([]));
    const fielProvider = deps.fielProvider ?? new InMemoryFielProvider();
    const jobStore = deps.jobStore ?? new InMemoryJobStore();

    // T-1 (ayer): la DescargaMasiva no incluye el día en curso completo.
    const now = new Date();
    const hasta = toIsoDate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    const desde =
      daysBack !== undefined
        ? toIsoDate(new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000))
        : `${now.getFullYear() - 1}-01-01`;

    for (const { rfc, hasPassword } of efirmas) {
      if (!hasPassword) continue;
      // Filtro por RFC habilitado (config per-RFC). Sin set, descarga todos.
      if (enabledRfcs && !enabledRfcs.has(rfc.toUpperCase())) continue;
      const material = await fielProvider.load(rfc).catch(() => null);
      if (!material) continue;

      const args: DownloadArgs = { tipo: "ambos", desde, hasta, rfc };
      const job = jobStore.create({ tipo: "ambos", desde, hasta, rfc });
      void runDownload(job, material, args).catch((err) => {
        jobStore.update(job.jobId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
          finishedAt: new Date().toISOString(),
        });
      });
    }
  };
}
