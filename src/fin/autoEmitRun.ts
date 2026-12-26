/**
 * autoEmitRun.ts — FEP #251 T2: orquestación del paso de auto-emisión.
 *
 * Recorre las facturas confirmadas con `autoEmit`, emite las vencidas vía
 * `facturar` con `origin: "auto"`, setea `lastEmittedDate` (idempotencia) y
 * notifica skips/errores por telemetry. Dependencias inyectables (testeable).
 */
import type { RecurringStore } from "./recurringStore.js";
import {
  isDueForAutoEmit,
  buildAutoEmitInput,
  driftExceeds,
  dueDateYmd,
} from "./autoEmit.js";
import type { FacturarInput, FacturarDeps, FacturarResult } from "../sat/emision/facturar.js";
import type { IdempotencyStore } from "../sat/emision/idempotency.js";

export interface AutoEmitDeps {
  recurringStore: RecurringStore;
  facturar: (input: FacturarInput, deps: FacturarDeps) => Promise<FacturarResult>;
  facturarDeps: FacturarDeps;
  /** Resuelve el régimen fiscal del emisor (del perfil), o null si no está. */
  getRegimenFiscal: (emisorRfc: string) => Promise<string | null>;
  /**
   * Resuelve la razón social exacta del emisor (del perfil fiscal), o null si
   * no está. Opcional: si no se inyecta, `facturar` cae al CN del CSD.
   */
  getEmisorNombre?: (emisorRfc: string) => Promise<string | null>;
  idempotencyStore: IdempotencyStore;
  /** Asigna Serie+Folio consecutivo (control interno). Default: serie/folio vacíos. */
  nextFolio?: (emisorRfc: string) => Promise<{ serie: string; folio: string }>;
  now?: () => Date;
  notify?: (event: string, data?: Record<string, unknown>) => void;
}

export type AutoEmitStatus =
  | "emitted"
  | "skip_drift"
  | "skip_no_prefill"
  | "skip_no_emisor"
  | "skip_no_regimen"
  | "error";

export interface AutoEmitItemResult {
  receptorRfc: string;
  status: AutoEmitStatus;
  uuid?: string;
  error?: string;
}

export interface AutoEmitResult {
  results: AutoEmitItemResult[];
}

function toYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function runAutoEmit(deps: AutoEmitDeps): Promise<AutoEmitResult> {
  const now = (deps.now ?? (() => new Date()))();
  const today = toYmd(now);
  const state = await deps.recurringStore.load();
  const results: AutoEmitItemResult[] = [];

  for (const rec of state.confirmed) {
    if (!isDueForAutoEmit(rec, now)) continue;

    if (driftExceeds(rec)) {
      deps.notify?.("auto_emit_skip", { receptorRfc: rec.receptorRfc, reason: "drift" });
      results.push({ receptorRfc: rec.receptorRfc, status: "skip_drift" });
      continue;
    }
    if (!rec.emisorRfc) {
      deps.notify?.("auto_emit_skip", { receptorRfc: rec.receptorRfc, reason: "no_emisor" });
      results.push({ receptorRfc: rec.receptorRfc, status: "skip_no_emisor" });
      continue;
    }
    const regimen = await deps.getRegimenFiscal(rec.emisorRfc);
    if (!regimen) {
      deps.notify?.("auto_emit_skip", { receptorRfc: rec.receptorRfc, reason: "no_regimen" });
      results.push({ receptorRfc: rec.receptorRfc, status: "skip_no_regimen" });
      continue;
    }
    // Razón social exacta del emisor (perfil fiscal) — best-effort, no bloquea.
    const emisorNombre = await (deps.getEmisorNombre?.(rec.emisorRfc) ?? Promise.resolve(null));
    const base = buildAutoEmitInput(rec, rec.emisorRfc, regimen);
    if (!base) {
      deps.notify?.("auto_emit_skip", { receptorRfc: rec.receptorRfc, reason: "no_prefill" });
      results.push({ receptorRfc: rec.receptorRfc, status: "skip_no_prefill" });
      continue;
    }
    if (emisorNombre) {
      base.emisorNombre = emisorNombre;
    }
    // Foliado consecutivo (control interno): auto-asignado.
    const folio = await (deps.nextFolio ?? (async () => ({ serie: "", folio: "" })))(
      rec.emisorRfc,
    );
    base.serie = folio.serie;
    base.folio = folio.folio;

    // Idempotencia per-ciclo: la clave cambia cada vencimiento, así que una
    // reemisión en un ciclo FUTURO no queda bloqueada por el replay.
    const idempotencyKey = `auto-emit:${rec.emisorRfc}:${rec.receptorRfc}:${dueDateYmd(rec)}`;
    const prior = await deps.idempotencyStore.get(idempotencyKey);
    if (prior) continue; // ya emitida este ciclo (replay tras timeout)

    try {
      const result = await deps.facturar(base, deps.facturarDeps);
      await deps.recurringStore.markAutoEmitted(rec.receptorRfc, today);
      await deps.idempotencyStore.set(idempotencyKey, {
        uuid: result.uuid,
        total: result.extracto.total,
      });
      deps.notify?.("invoice_issued", { origin: "auto", is_new_receptor: false, uuid: result.uuid });
      results.push({ receptorRfc: rec.receptorRfc, status: "emitted", uuid: result.uuid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      deps.notify?.("auto_emit_error", { receptorRfc: rec.receptorRfc, error: msg });
      results.push({ receptorRfc: rec.receptorRfc, status: "error", error: msg });
    }
  }

  return { results };
}
