import { randomUUID } from "node:crypto";
import type { DownloadPhase } from "./parse.js";
import { buildRequestKey } from "./artifacts.js";

/**
 * In-memory download job registry (T2).
 *
 * `cfdi_download` is async by contract: it starts a job and returns a job id;
 * `cfdi_download_status` polls it. T2 keeps jobs in memory (a restart loses
 * them); persistence is a later task. No nodecfdi here — jest-safe.
 */

export type DownloadJobStatus = "running" | "completed" | "failed";

export interface DownloadJobResult {
  accepted: number;
  rejected: number;
  cfdiCount: number;
}

export interface DownloadJob {
  jobId: string;
  status: DownloadJobStatus;
  phase: DownloadPhase;
  tipo: string;
  desde: string;
  hasta: string;
  rfc: string;
  startedAt: string;
  finishedAt?: string;
  result?: DownloadJobResult;
  error?: string;
  /** Conteo de facturas bajadas en la corrida (totalFiles del upload). */
  itemCount?: number;
}

export interface NewJobInput {
  tipo: string;
  desde: string;
  hasta: string;
  rfc: string;
}

export interface JobStore {
  create(input: NewJobInput): DownloadJob;
  get(jobId: string): DownloadJob | undefined;
  update(jobId: string, patch: Partial<DownloadJob>): DownloadJob | undefined;
  lastCompleted(): DownloadJob | undefined;
  /** Jobs más recientes primero, máximo `limit` (default 20). */
  recent(limit?: number): DownloadJob[];
}

export class InMemoryJobStore implements JobStore {
  private readonly jobs = new Map<string, DownloadJob>();
  private readonly order: string[] = [];

  create(input: NewJobInput): DownloadJob {
    const job: DownloadJob = {
      jobId: randomUUID(),
      status: "running",
      phase: "autentica",
      tipo: input.tipo,
      desde: input.desde,
      hasta: input.hasta,
      rfc: input.rfc,
      startedAt: new Date().toISOString(),
    };
    this.jobs.set(job.jobId, job);
    this.order.push(job.jobId);
    return job;
  }

  get(jobId: string): DownloadJob | undefined {
    return this.jobs.get(jobId);
  }

  update(jobId: string, patch: Partial<DownloadJob>): DownloadJob | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    const updated = { ...job, ...patch };
    this.jobs.set(jobId, updated);
    return updated;
  }

  lastCompleted(): DownloadJob | undefined {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const job = this.jobs.get(this.order[i]);
      if (job?.status === "completed") return job;
    }
    return undefined;
  }

  recent(limit = 20): DownloadJob[] {
    const out: DownloadJob[] = [];
    for (let i = this.order.length - 1; i >= 0 && out.length < limit; i--) {
      const job = this.jobs.get(this.order[i]);
      if (job) out.push(job);
    }
    return out;
  }
}

// ── Estado / historial de descargas (puro, #257) ──────────────────────────

export type DownloadRunState = "idle" | "running";

export interface DownloadRunRecord {
  jobId: string;
  status: DownloadJobStatus;
  phase: DownloadPhase | null;
  rfc: string;
  startedAt: string;
  finishedAt: string | null;
  itemCount: number;
  error: string | null;
  /**
   * Clave determinística del request (rfc + periodo). Identifica en el índice
   * local (`CfdiIndexEntry.requestKey`) las facturas descargadas en ESTA
   * corrida, para el filtro "nuevas" de la notificación (issue #261).
   */
  requestKey: string;
}

export interface DownloadStatus {
  state: DownloadRunState;
  /** Fase del job en curso (autentica/solicitud/verificacion/descarga/upload). */
  runningPhase: DownloadPhase | null;
  /** Última corrida terminada (completed o failed); null si no hay ninguna. */
  lastRun: DownloadRunRecord | null;
  /** Historial reciente (más reciente primero), máximo `historyLimit`. */
  history: DownloadRunRecord[];
}

function toRunRecord(job: DownloadJob): DownloadRunRecord {
  return {
    jobId: job.jobId,
    status: job.status,
    phase: job.phase ?? null,
    rfc: job.rfc,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt ?? null,
    itemCount: job.itemCount ?? job.result?.cfdiCount ?? 0,
    error: job.error ?? null,
    requestKey: buildRequestKey(job.rfc, job.desde, job.hasta),
  };
}

/**
 * Normaliza el estado de las descargas para la UI (#257): idle/running +
 * última corrida terminada + historial reciente. `jobs` debe venir ordenado
 * del más reciente al más viejo (como `JobStore.recent()`).
 */
export function summarizeDownloadStatus(
  jobs: DownloadJob[],
  historyLimit = 5,
): DownloadStatus {
  const runningJob = jobs.find((j) => j.status === "running");
  const lastFinished = jobs.find((j) => j.status !== "running");
  return {
    state: runningJob ? "running" : "idle",
    runningPhase: runningJob?.phase ?? null,
    lastRun: lastFinished ? toRunRecord(lastFinished) : null,
    history: jobs.slice(0, historyLimit).map(toRunRecord),
  };
}
