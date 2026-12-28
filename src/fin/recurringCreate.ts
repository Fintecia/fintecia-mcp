/**
 * recurringCreate.ts — FEP #268 T2: builders de creación de una recurrente.
 *
 * Un solo punto para derivar el payload de `create` del backend a partir de:
 *   - (S2) una factura nueva recién armada (`FacturarInput`), y
 *   - (S1) un pre-fill detectado / factura emitida.
 *
 * Puro y sin I/O. Los defaults de agenda (frecuencia natural + día del mes +
 * autoEmit) son configurables por el caller; la webapp expone el checkbox/select.
 */

import type { FacturarInput } from "../sat/emision/facturar.js";
import type {
  RecurringConcepto,
  RecurringInvoicePrefill,
  RecurringTaxLine,
} from "./recurringStore.js";

/** Frecuencia natural del backend (mismo catálogo que el modelo de mvp). */
export type RecurringFrequency = "quincenal" | "mensual" | "trimestral" | "anual";

/** Payload de `create` del endpoint `/api/v1/mcp/recurring-invoices`. */
export interface RecurringCreatePayload {
  receptorRfc: string;
  receptorNombre: string;
  codigoPostal?: string;
  regimenFiscalReceptor?: string;
  usoCfdi?: string;
  monto: number;
  concepto: string;
  frequency: RecurringFrequency;
  dayOfMonth: number;
  autoEmit: boolean;
  prefill?: RecurringInvoicePrefill;
}

/** Defaults de agenda de la creación manual (el usuario los ajusta en la UI). */
export interface RecurringScheduleDefaults {
  frequency?: RecurringFrequency;
  dayOfMonth?: number;
  autoEmit?: boolean;
}

const DEFAULT_DAY_OF_MONTH = 15;

/** Total del CFDI = Σ (cantidad×valorUnitario) + traslados − retenciones. */
export function facturaTotal(factura: FacturarInput): number {
  const subtotal = factura.conceptos.reduce(
    (s, c) => s + c.cantidad * c.valorUnitario,
    0,
  );
  const traslados = factura.conceptos.reduce(
    (s, c) => s + (c.traslados ?? []).reduce((a, t) => a + t.importe, 0),
    0,
  );
  const retenciones = factura.conceptos.reduce(
    (s, c) => s + (c.retenciones ?? []).reduce((a, t) => a + t.importe, 0),
    0,
  );
  return subtotal + traslados - retenciones;
}

/** Intervalo detectado (días) → frecuencia natural del backend. */
export function frequencyFromIntervalDays(intervalDays: number): RecurringFrequency {
  if (intervalDays < 10) return "mensual"; // semanal no soportado → default mensual
  if (intervalDays <= 20) return "quincenal";
  if (intervalDays <= 60) return "mensual";
  if (intervalDays <= 180) return "trimestral";
  return "anual";
}

function mapTaxLine(t: { impuesto: string; tipoFactor: string; tasaOCuota: number | null; base: number; importe: number }): RecurringTaxLine {
  return { impuesto: t.impuesto, tipoFactor: t.tipoFactor, tasaOCuota: t.tasaOCuota, base: t.base, importe: t.importe };
}

function mapConcepto(c: {
  claveProdServ: string;
  cantidad: number;
  claveUnidad: string;
  descripcion: string;
  valorUnitario: number;
  objetoImp: string;
  traslados?: Array<{ impuesto: string; tipoFactor: string; tasaOCuota: number | null; base: number; importe: number }>;
  retenciones?: Array<{ impuesto: string; tipoFactor: string; tasaOCuota: number | null; base: number; importe: number }>;
}): RecurringConcepto {
  return {
    claveProdServ: c.claveProdServ,
    cantidad: c.cantidad,
    claveUnidad: c.claveUnidad,
    descripcion: c.descripcion,
    valorUnitario: c.valorUnitario,
    objetoImp: c.objetoImp,
    traslados: (c.traslados ?? []).map(mapTaxLine),
    retenciones: (c.retenciones ?? []).map(mapTaxLine),
  };
}

function buildPrefill(factura: FacturarInput): RecurringInvoicePrefill {
  return {
    receptorNombre: factura.receptor.nombre,
    receptorCodigoPostal: factura.receptor.codigoPostal,
    receptorRegimenFiscalReceptor: factura.receptor.regimenFiscalReceptor,
    receptorUsoCFDI: factura.receptor.usoCfdi,
    formaPago: factura.formaPago,
    metodoPago: factura.metodoPago,
    moneda: factura.moneda,
    lugarExpedicion: factura.lugarExpedicion,
    conceptos: factura.conceptos.map(mapConcepto),
  };
}

/**
 * S2 — de una factura nueva a su payload de recurrente. El concepto es la
 * descripción del primer concepto; el monto es el total del CFDI.
 */
export function buildCreateFromFactura(
  factura: FacturarInput,
  schedule: RecurringScheduleDefaults = {},
): RecurringCreatePayload {
  return {
    receptorRfc: factura.receptor.rfc,
    receptorNombre: factura.receptor.nombre,
    codigoPostal: factura.receptor.codigoPostal,
    regimenFiscalReceptor: factura.receptor.regimenFiscalReceptor,
    usoCfdi: factura.receptor.usoCfdi,
    monto: facturaTotal(factura),
    concepto: factura.conceptos[0]?.descripcion ?? "",
    frequency: schedule.frequency ?? "mensual",
    dayOfMonth: schedule.dayOfMonth ?? DEFAULT_DAY_OF_MONTH,
    autoEmit: schedule.autoEmit ?? false,
    prefill: buildPrefill(factura),
  };
}

/**
 * S1 — de un pre-fill detectado (o factura emitida) a su payload de recurrente.
 */
export function buildCreateFromPrefill(
  prefill: RecurringInvoicePrefill,
  receptorRfc: string,
  monto: number,
  schedule: RecurringScheduleDefaults = {},
): RecurringCreatePayload {
  return {
    receptorRfc,
    receptorNombre: prefill.receptorNombre ?? "",
    codigoPostal: prefill.receptorCodigoPostal ?? undefined,
    regimenFiscalReceptor: prefill.receptorRegimenFiscalReceptor ?? undefined,
    usoCfdi: prefill.receptorUsoCFDI ?? undefined,
    monto,
    concepto: prefill.conceptos[0]?.descripcion ?? "",
    frequency: schedule.frequency ?? "mensual",
    dayOfMonth: schedule.dayOfMonth ?? DEFAULT_DAY_OF_MONTH,
    autoEmit: schedule.autoEmit ?? false,
    prefill,
  };
}
