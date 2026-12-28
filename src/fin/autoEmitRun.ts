/**
 * autoEmitRun.ts — FEP #268 T4: motor ÚNICO de auto-emisión (S11).
 *
 * Reemplaza el motor viejo (FEP #251) que llamaba `facturar()` directo y
 * salteaba PDF/email/upload. Ahora:
 *   - el scheduler cloud ya marcó `due` las recurrentes vencidas (backend);
 *   - el MCP lee el lote `due` (aprobación explícita en batch en la webapp);
 *   - emite cada una con `emitirFactura()` (post-timbrado completo: PDF +
 *     email + upload del extracto, S5);
 *   - y hace el claim atómico `due → emitted` en el backend (S8).
 *
 * Dependencias todas inyectables para STRICT TDD. El `facturar()` de bajo nivel
 * NO se llama acá: vive solo en `emitirFactura.ts` (guard "un solo motor").
 */

import type { FacturarInput } from "../sat/emision/facturar.js";
import type {
  EmitirFacturaDeps,
  EmitirFacturaResult,
} from "../sat/emision/emitirFactura.js";
import { buildFacturarInputFromRecurring } from "./autoEmit.js";
import { deriveUiState } from "./recurringUiState.js";
import type { RecurringInvoiceWire } from "./recurringClient.js";

/** Acceso al backend para el lote due + el claim atómico. */
export interface RecurringEmissionBackend {
  listDue(taxpayerRfc: string): Promise<RecurringInvoiceWire[]>;
  claim(taxpayerRfc: string, id: string): Promise<unknown>;
}

export interface AutoEmitDeps {
  taxpayerRfc: string;
  backend: RecurringEmissionBackend;
  /** Orquestación post-timbrado compartida (folio → facturar → PDF → email → upload). */
  emitirFactura: (
    input: FacturarInput,
    idempotencyKey: string | undefined,
    deps: EmitirFacturaDeps,
  ) => Promise<EmitirFacturaResult>;
  /** Deps de emisión (loadFiel/stamp/emitidosStore) + `origin: "auto"`. */
  emitirDeps: EmitirFacturaDeps;
  /** Resuelve el régimen fiscal del emisor (del perfil), o null si no está. */
  getRegimenFiscal: (emisorRfc: string) => Promise<string | null>;
  getEmisorNombre?: (emisorRfc: string) => Promise<string | null>;
  notify?: (event: string, data?: Record<string, unknown>) => void;
  now?: () => Date;
  /** Aprobación individual: emitir SOLO esta recurrente (una a una, S8). */
  onlyId?: string;
}

export type AutoEmitStatus = "emitted" | "skip_no_prefill" | "skip_no_regimen" | "error";

export interface AutoEmitItemResult {
  id: string;
  receptorRfc: string;
  status: AutoEmitStatus;
  uuid?: string;
  error?: string;
}

export interface AutoEmitResult {
  results: AutoEmitItemResult[];
}

export async function runAutoEmit(deps: AutoEmitDeps): Promise<AutoEmitResult> {
  const due = await deps.backend.listDue(deps.taxpayerRfc);
  const results: AutoEmitItemResult[] = [];
  const now = deps.now?.() ?? new Date();

  for (const rec of due) {
    // Aprobación individual (S8): emitir SOLO la recurrente pedida, una a una.
    if (deps.onlyId && rec.id !== deps.onlyId) continue;

    const vencida = deriveUiState(rec, now) === "vencida";
    if (vencida) {
      // Modo de fallo (S9): una due emitida TARDE (fuera del buffer del mes de
      // vencimiento) es leading indicator de churn.
      deps.notify?.("recurring_due_expired", {
        id: rec.id,
        nextDueDate: rec.nextDueDate,
      });
      // Batch (sin `onlyId`): la vencida NO se emite — se decide una a una
      // (emitir tarde / cancelar, S8). Individual (`onlyId`): sí, es el
      // "emitir tarde" explícito (CFDI con Fecha = expedición real, S13).
      if (!deps.onlyId) continue;
    }

    const regimen = await deps.getRegimenFiscal(rec.emisorRfc);
    if (!regimen) {
      deps.notify?.("auto_emit_skip", { id: rec.id, reason: "no_regimen" });
      results.push({ id: rec.id, receptorRfc: rec.receptorRfc, status: "skip_no_regimen" });
      continue;
    }

    const base = buildFacturarInputFromRecurring(rec, rec.emisorRfc, regimen);
    if (!base) {
      deps.notify?.("auto_emit_skip", { id: rec.id, reason: "no_prefill" });
      results.push({ id: rec.id, receptorRfc: rec.receptorRfc, status: "skip_no_prefill" });
      continue;
    }

    const emisorNombre = await (deps.getEmisorNombre?.(rec.emisorRfc) ??
      Promise.resolve(null));
    if (emisorNombre) base.emisorNombre = emisorNombre;

    // Idempotencia per-ciclo: la clave cambia con cada nextDueDate, así una
    // reemisión en un ciclo FUTURO no queda bloqueada por el replay.
    const idempotencyKey = `auto-emit:${rec.emisorRfc}:${rec.id}:${rec.nextDueDate ?? ""}`;

    try {
      const result = await deps.emitirFactura(base, idempotencyKey, deps.emitirDeps);
      // Claim atómico due→emitted (S8): solo si seguía due. Un conflicto (otra
      // sesión ya emitió) se reporta como error, no se re-timbra.
      if (!result.idempotentReplay) {
        await deps.backend.claim(deps.taxpayerRfc, rec.id);
      }
      results.push({ id: rec.id, receptorRfc: rec.receptorRfc, status: "emitted", uuid: result.uuid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      deps.notify?.("auto_emit_error", { id: rec.id, error: msg });
      results.push({ id: rec.id, receptorRfc: rec.receptorRfc, status: "error", error: msg });
    }
  }

  return { results };
}
