/**
 * Orquestación compartida "facturar en un clic" (FEP #220, T10).
 *
 * UN solo flujo post-timbrado, compartido por el tool `cfdi_emitir` (agente) y
 * el endpoint `/api/emitir` (webapp). Antes estaba DUPLICADO en ambos entry
 * points y derivó en silencio: folio/serie vacío en la webapp, evento
 * `invoice_issued` ausente y extracto contable sin subir. Acá vive UNA vez, en
 * el orden del Anexo 20:
 *   folio → idempotencia → facturar → evento → idempotencia-set → PDF →
 *   email → upload del extracto.
 *
 * El folio/serie es control interno del emisor (folioStore), NUNCA del caller:
 * cualquier `serie`/`folio` que el caller mande se ignora y se auto-asigna.
 *
 * Puro respecto de sus dependencias (todas inyectables) para STRICT TDD. Los
 * entry points pasan `facturarDeps` (loadFiel, stamp, emitidosStore) — la
 * llamada a `facturar()` de bajo nivel vive SOLO acá (y en `autoEmitRun.ts`,
 * que es otro flujo). El guard `check-emision-single-source.sh` lo enforcea.
 */

import {
  facturar,
  type FacturarInput,
  type FacturarDeps,
} from "./facturar.js";
import { buildFacturaPdf } from "./pdf.js";
import { sendFacturaEmail, type EmailStatus } from "./email.js";
import { UploadClient } from "../upload.js";
import type { FolioStore } from "../../fin/folioStore.js";
import type { RecurringStore } from "../../fin/recurringStore.js";
import type { IdempotencyStore } from "./idempotency.js";
import type { ExtractoContable } from "../cfdi/types.js";

/** Transporte del backend (email + upload del extracto). Inyectable (tests). */
export interface EmitirBackendDeps {
  baseUrl?: string;
  getAuthToken?: () => Promise<string | null>;
  fetchFn?: typeof fetch;
}

/** Dependencias de la orquestación (todas inyectables). */
export interface EmitirFacturaDeps {
  /** Deps de `facturar()`: loadFiel, stamp, emitidosStore, now. */
  facturarDeps: FacturarDeps;
  folioStore: FolioStore;
  idempotencyStore: IdempotencyStore;
  recurringStore: RecurringStore;
  /** Telemetría invoice_issued (opcional; ausente en tests). */
  emit?: (event: string, data?: Record<string, unknown>) => void;
  /**
   * Override del `origin` del evento invoice_issued (FEP #268 S5): el auto-emit
   * pasa `auto`; la emisión manual de una recurrente pasa `recurring`. Si no se
   * provee, se deriva del store local (compat con el flujo manual).
   */
  origin?: 'manual' | 'recurring' | 'auto';
  /** Transporte backend para email + upload del extracto. */
  backend: EmitirBackendDeps;
}

export type EmitirFacturaResult =
  | { idempotentReplay: true; uuid: string; total: number }
  | {
      idempotentReplay: false;
      uuid: string;
      xmlTimbrado: string;
      localPath: string;
      extracto: ExtractoContable;
      pdf: Buffer | null;
      pdfError: string | null;
      emailStatus: EmailStatus;
      emailError: string | null;
      uploadStatus: "ok" | "failed";
      uploadError: string | null;
      serie: string;
      folio: string;
    };

export async function emitirFactura(
  input: FacturarInput,
  idempotencyKey: string | undefined,
  deps: EmitirFacturaDeps,
): Promise<EmitirFacturaResult> {
  // 1. Idempotencia: replay → no re-timbra ni consume folio/PAC.
  if (idempotencyKey) {
    const prior = await deps.idempotencyStore.get(idempotencyKey);
    if (prior) {
      return { idempotentReplay: true, uuid: prior.uuid, total: prior.total };
    }
  }

  // 2. Foliado consecutivo (control interno): auto-asignado, NUNCA del caller.
  const next = await deps.folioStore.nextFolio(input.emisorRfc);
  const serie = next.serie;
  const folio = next.folio;
  const factura: FacturarInput = { ...input, serie, folio };

  // 3. facturar (cargar CSD → generar → sellar → validar → timbrar → guardar).
  const result = await facturar(factura, deps.facturarDeps);

  // 4. Idempotencia-set INMEDIATAMENTE tras facturar: si un paso posterior
  //    (evento/PDF/email/upload) falla, un retry con el mismo key hace replay
  //    en vez de re-timbrar un segundo CFDI.
  if (idempotencyKey) {
    await deps.idempotencyStore.set(idempotencyKey, {
      uuid: result.uuid,
      total: result.extracto.total,
    });
  }

  // 5. Evento invoice_issued (noun_verb, #264) + origin manual/recurring +
  // is_new_receptor (first-vs-recurring como atributo, no como evento).
  {
    const receptorRfc = factura.receptor.rfc;
    const first = !(await deps.recurringStore.hasEmitted(receptorRfc));
    const state = await deps.recurringStore.load();
    const origin = deps.origin ??
      (state.confirmed.some((c) => c.receptorRfc === receptorRfc)
        ? "recurring"
        : "manual");
    await deps.recurringStore.markEmitted(receptorRfc);
    deps.emit?.("invoice_issued", { origin, is_new_receptor: first });
  }

  // 6. PDF (best-effort): el CFDI YA está timbrado, un fallo NO lanza.
  let pdf: Buffer | null = null;
  let pdfError: string | null = null;
  try {
    pdf = await buildFacturaPdf(result.xmlTimbrado);
  } catch (e) {
    pdfError = (e as Error).message;
  }

  // 7. Email post-timbrado (best-effort).
  let emailStatus: EmailStatus = "skipped";
  let emailError: string | null = null;
  if (pdf) {
    try {
      const emailResult = await sendFacturaEmail(
        {
          taxpayerRfc: factura.emisorRfc,
          uuid: result.uuid,
          xmlTimbrado: result.xmlTimbrado,
          pdf,
          receptorRfc: factura.receptor.rfc,
          serie,
          folio,
        },
        {
          uploadBaseUrl: deps.backend.baseUrl,
          getAuthToken: deps.backend.getAuthToken,
          fetchFn: deps.backend.fetchFn,
        },
      );
      emailStatus = emailResult.emailStatus;
      emailError = emailResult.emailError;
    } catch (e) {
      emailStatus = "failed";
      emailError = (e as Error).message;
    }
  }

  // 8. Upload del extracto contable (best-effort): el backend corre cfdiToEntry.
  let uploadStatus: "ok" | "failed" = "ok";
  let uploadError: string | null = null;
  if (deps.backend.baseUrl) {
    try {
      const idToken = await (deps.backend.getAuthToken?.() ?? Promise.resolve(null));
      if (!idToken) {
        throw new Error("No autenticado: falta el idToken (fintecia_login)");
      }
      const client = new UploadClient({
        baseUrl: deps.backend.baseUrl,
        idToken,
        fetchFn: deps.backend.fetchFn,
      });
      await client.uploadExtractos({
        taxpayerRfc: factura.emisorRfc,
        cfdis: [result.extracto],
      });
    } catch (e) {
      uploadStatus = "failed";
      uploadError = (e as Error).message;
    }
  }

  return {
    idempotentReplay: false,
    uuid: result.uuid,
    xmlTimbrado: result.xmlTimbrado,
    localPath: result.localPath,
    extracto: result.extracto,
    pdf,
    pdfError,
    emailStatus,
    emailError,
    uploadStatus,
    uploadError,
    serie,
    folio,
  };
}
