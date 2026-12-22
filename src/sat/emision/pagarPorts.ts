/**
 * Puertos (driven) del flujo "registrar pago" (FEP #251, S7).
 *
 * Implementan las dos dependencias que `registrarPago` aún no tenía resueltas:
 *   - `loadFacturaPpd(uuid)`: busca la factura PPD emitida por UUID en el store
 *     de emitidos y la convierte en `FacturaPpdInfo`.
 *   - `pagosPrevios(uuid)`: lista los RECs (`TipoDeComprobante="P"`) ya emitidos
 *     cuyo `DoctoRelacionado.IdDocumento` apunta a la factura, devolviendo sus
 *     `impPagado` (de ahí `buildPagoInput` deriva numParcialidad y saldo).
 *
 * Ambos escanean TODOS los meses del store (la ventana corta local por mes de
 * `emitidos-store.ts`) y parsean los XML. También expone `listFacturasPpd`
 * (para la UI de la webapp) y `validarPagoRequest` (validación del body del
 * endpoint, incluyendo el rechazo de sobrepago).
 */

import { parseCfdiXml } from "../cfdi/parser.js";
import type { CfdiData } from "../cfdi/types.js";
import type { EmitidosStore } from "./emitidos-store.js";
import type { FacturaPpdInfo } from "./pagar.js";

/** Escanea todos los emitidos (todos los meses) y devuelve los CFDI parseados. */
async function scanEmitidos(store: EmitidosStore): Promise<CfdiData[]> {
  const cfdis: CfdiData[] = [];
  for (const mes of await store.months()) {
    for (const file of await store.list(mes)) {
      const uuid = file.replace(/\.xml$/, "");
      const xml = await store.load(uuid, mes);
      if (!xml) continue;
      try {
        cfdis.push(parseCfdiXml(xml));
      } catch {
        // XML corrupto/ilegible → no cuenta para el saldo.
      }
    }
  }
  return cfdis;
}

/**
 * Busca la factura (no-REC) por UUID en el store de emitidos. Devuelve el
 * `CfdiData` completo (el endpoint necesita además emisor/exportación/
 * lugarExpedicion) o null si no existe.
 */
export async function findFacturaPpd(
  store: EmitidosStore,
  uuid: string,
): Promise<CfdiData | null> {
  const cfdis = await scanEmitidos(store);
  return (
    cfdis.find((c) => c.uuid === uuid && c.tipoDeComprobante !== "P") ?? null
  );
}

/** Deriva `ObjetoImpDR` del documento (02 sí objeto, 01 no objeto). */
function deriveObjetoImpDR(factura: CfdiData): string {
  const objs = new Set(
    factura.conceptos.map((c) => c.objetoImp).filter((o): o is string => !!o),
  );
  if (objs.has("02") || objs.has("03")) return "02";
  return "01";
}

/** Puerto `loadFacturaPpd`: factura PPD por UUID → `FacturaPpdInfo` o null. */
export function makeLoadFacturaPpd(
  store: EmitidosStore,
): (uuid: string) => Promise<FacturaPpdInfo | null> {
  return async (uuid) => {
    const factura = await findFacturaPpd(store, uuid);
    if (!factura) return null;
    return {
      total: factura.total,
      objetoImpDR: deriveObjetoImpDR(factura),
      monedaDR: factura.moneda,
      receptor: {
        rfc: factura.receptorRfc,
        nombre: factura.receptorNombre ?? "",
        codigoPostal: factura.receptorDomicilioFiscalReceptor ?? "",
        regimenFiscalReceptor: factura.receptorRegimenFiscalReceptor ?? "",
        usoCfdi: factura.receptorUsoCFDI ?? "",
      },
    };
  };
}

/** Puerto `pagosPrevios`: montos (`impPagado`) de los RECs de la factura. */
export function makePagosPrevios(
  store: EmitidosStore,
): (uuid: string) => Promise<number[]> {
  return async (uuid) => {
    const cfdis = await scanEmitidos(store);
    return cfdis
      .filter((c) => c.tipoDeComprobante === "P" && c.pagosComplemento)
      .flatMap((c) => c.pagosComplemento!.pagos)
      .flatMap((p) => p.doctosRelacionados)
      .filter((d) => d.idDocumento === uuid)
      .map((d) => d.impPagado);
  };
}

/** Item de la lista de facturas PPD para la UI (con su saldo insoluto). */
export interface FacturaPpdListItem {
  uuid: string;
  total: number;
  saldoInsoluto: number;
  emisorRfc: string;
  receptorRfc: string;
  receptorNombre: string | null;
}

/** Lista las facturas PPD emitidas (metodo PPD) con su saldo insoluto actual. */
export async function listFacturasPpd(
  store: EmitidosStore,
): Promise<FacturaPpdListItem[]> {
  const cfdis = await scanEmitidos(store);
  const facturas = cfdis.filter(
    (c) => c.tipoDeComprobante !== "P" && c.metodoPago === "PPD",
  );
  const recs = cfdis.filter((c) => c.tipoDeComprobante === "P");

  const previosPorUuid = new Map<string, number>();
  for (const rec of recs) {
    for (const pago of rec.pagosComplemento?.pagos ?? []) {
      for (const d of pago.doctosRelacionados) {
        previosPorUuid.set(
          d.idDocumento,
          (previosPorUuid.get(d.idDocumento) ?? 0) + d.impPagado,
        );
      }
    }
  }

  return facturas.map((f) => {
    const pagado = previosPorUuid.get(f.uuid) ?? 0;
    return {
      uuid: f.uuid,
      total: f.total,
      saldoInsoluto: roundCents(f.total - pagado),
      emisorRfc: f.emisorRfc,
      receptorRfc: f.receptorRfc,
      receptorNombre: f.receptorNombre,
    };
  });
}

function roundCents(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Resultado de `validarPagoRequest` (datos saneados, listos para el flujo). */
export interface PagoRequestValido {
  facturaUuid: string;
  monto: number;
  fechaPago: string;
  formaDePagoP: string;
}

/**
 * Valida el body del endpoint `POST /api/registrar-pago`. Reglas:
 *   - `facturaUuid`, `fechaPago`, `formaDePagoP` no vacíos.
 *   - `monto` numérico, > 0, con máximo 2 decimales (pesos) y ≤ `saldoInsoluto`
 *     (rechaza el sobrepago ANTES de llegar a `buildPagoInput`).
 */
export function validarPagoRequest(
  raw: Record<string, unknown>,
  saldoInsoluto: number,
): { ok: true; value: PagoRequestValido } | { ok: false; error: string } {
  const facturaUuid = typeof raw.facturaUuid === "string" ? raw.facturaUuid.trim() : "";
  if (!facturaUuid) return { ok: false, error: "facturaUuid es requerido" };

  const fechaPago = typeof raw.fechaPago === "string" ? raw.fechaPago.trim() : "";
  if (!fechaPago) return { ok: false, error: "fechaPago es requerida" };

  const formaDePagoP =
    typeof raw.formaDePagoP === "string" ? raw.formaDePagoP.trim() : "";
  if (!formaDePagoP) return { ok: false, error: "formaDePagoP es requerida" };

  const monto = raw.monto;
  if (typeof monto !== "number" || !Number.isFinite(monto) || monto <= 0) {
    return { ok: false, error: "monto debe ser un número mayor a 0" };
  }
  // Máximo 2 decimales (pesos con centavos): rechaza residuos de flotante.
  if (Math.abs(monto * 100 - Math.round(monto * 100)) > 1e-6) {
    return { ok: false, error: "monto debe tener máximo 2 decimales" };
  }
  const cents = roundCents(monto);
  if (cents > saldoInsoluto) {
    return { ok: false, error: "sobrepago: el monto excede el saldo insoluto" };
  }

  return { ok: true, value: { facturaUuid, monto: cents, fechaPago, formaDePagoP } };
}
