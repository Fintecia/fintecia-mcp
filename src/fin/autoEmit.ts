/**
 * autoEmit.ts — FEP #251 T2: lógica pura del paso de auto-emisión.
 *
 * Dado el estado recurrente (confirmed con `prefill` + `autoEmit`), "hoy" y el
 * emisor, decide qué facturas están vencidas y sin emitir este ciclo, y arma el
 * `FacturarInput` correspondiente mapeando el prefill enriquecido (FEP #251) —
 * sin derivar impuestos: base/tipoFactor/tasaOCuota ya vienen del prefill.
 *
 * Puro y sin I/O: testeable en unit.
 */
import type {
  RecurringInvoiceRecord,
  RecurringInvoicePrefill,
  RecurringConcepto,
  RecurringTaxLine,
} from "./recurringStore.js";
import type { RecurringInvoiceWire } from "./recurringClient.js";
import type { FacturarInput } from "../sat/emision/facturar.js";
import type {
  ReceptorInput,
  ConceptoInput,
  TrasladoInput,
} from "../sat/emision/types.js";

/** Tolerancia de drift (mismo umbral que la detección, FEP #246). */
const DRIFT_TOLERANCE = 0.3;

function toYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** `ymd` (YYYY-MM-DD) + `days` días → Date (UTC, para comparar fechas sin TZ). */
function addDays(ymd: string, days: number): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

/** Total del prefill = Σ (cantidad×valorUnitario) + traslados − retenciones. */
export function prefillTotal(prefill: RecurringInvoicePrefill): number {
  const subtotal = prefill.conceptos.reduce(
    (s, c) => s + c.cantidad * c.valorUnitario,
    0,
  );
  const traslados = prefill.conceptos.reduce(
    (s, c) => s + c.traslados.reduce((a, t) => a + t.importe, 0),
    0,
  );
  const retenciones = prefill.conceptos.reduce(
    (s, c) => s + c.retenciones.reduce((a, t) => a + t.importe, 0),
    0,
  );
  return subtotal + traslados - retenciones;
}

/** ¿Vencida (`lastDate + intervalDays <= hoy`) y no emitida este ciclo? */
export function isDueForAutoEmit(rec: RecurringInvoiceRecord, now: Date): boolean {
  if (rec.autoEmit !== true) return false;
  if (!rec.lastDate) return false;
  const due = addDays(rec.lastDate, rec.intervalDays);
  if (now.getTime() < due.getTime()) return false;
  if (rec.lastEmittedDate && rec.lastEmittedDate >= toYmd(due)) return false;
  return true;
}

/** Fecha de vencimiento del ciclo actual (YYYY-MM-DD) — clave de idempotencia. */
export function dueDateYmd(rec: RecurringInvoiceRecord): string {
  return toYmd(addDays(rec.lastDate, rec.intervalDays));
}

function mapTaxLine(t: RecurringTaxLine): TrasladoInput {
  return {
    impuesto: t.impuesto,
    tipoFactor: (t.tipoFactor || "Tasa") as TrasladoInput["tipoFactor"],
    tasaOCuota: t.tasaOCuota,
    base: t.base,
    importe: t.importe,
  };
}

function mapConcepto(c: RecurringConcepto): ConceptoInput {
  return {
    claveProdServ: c.claveProdServ,
    cantidad: c.cantidad,
    claveUnidad: c.claveUnidad,
    descripcion: c.descripcion,
    valorUnitario: c.valorUnitario,
    objetoImp: c.objetoImp ?? "01",
    traslados: c.traslados.map(mapTaxLine),
    retenciones: c.retenciones.map(mapTaxLine),
  };
}

/**
 * Arma el `FacturarInput` desde el prefill persistido. Devuelve `null` si el
 * record no tiene prefill (no se puede emitir). Para PPD fuerza
 * `formaPago = "99"` (el impuesto se resuelve en el REC, S7).
 */
export function buildAutoEmitInput(
  rec: RecurringInvoiceRecord,
  emisorRfc: string,
  emisorRegimenFiscal: string,
): FacturarInput | null {
  const p = rec.prefill;
  if (!p) return null;
  const isPpd = p.metodoPago === "PPD";
  const receptor: ReceptorInput = {
    rfc: rec.receptorRfc,
    nombre: p.receptorNombre ?? "",
    codigoPostal: p.receptorCodigoPostal ?? "",
    regimenFiscalReceptor: p.receptorRegimenFiscalReceptor ?? "",
    usoCfdi: p.receptorUsoCFDI ?? "",
  };
  return {
    emisorRfc,
    emisorRegimenFiscal,
    receptor,
    conceptos: p.conceptos.map(mapConcepto),
    formaPago: isPpd ? "99" : (p.formaPago ?? "01"),
    metodoPago: isPpd ? "PPD" : "PUE",
    moneda: p.moneda || "MXN",
    exportacion: "01",
    lugarExpedicion: p.lugarExpedicion ?? "",
  };
}

/** Guard de drift: el total del prefill difiere de `averageAmount` más de ±30%. */
export function driftExceeds(rec: RecurringInvoiceRecord): boolean {
  const p = rec.prefill;
  if (!p) return true; // sin prefill → no se puede auto-emitir
  const avg = rec.averageAmount;
  if (avg <= 0) return false;
  return Math.abs(prefillTotal(p) - avg) > avg * DRIFT_TOLERANCE;
}

/**
 * Arma el `FacturarInput` desde una recurrente del backend (shape wire) + emisor
 * (FEP #268, S8). Devuelve `null` si no hay prefill/conceptos (no se puede
 * emitir). Para PPD fuerza `formaPago = "99"` (el impuesto se resuelve en el REC).
 */
export function buildFacturarInputFromRecurring(
  rec: RecurringInvoiceWire,
  emisorRfc: string,
  emisorRegimenFiscal: string,
): FacturarInput | null {
  const p = rec.prefill;
  if (!p || p.conceptos.length === 0) return null;
  const isPpd = p.metodoPago === "PPD";
  const receptor: ReceptorInput = {
    rfc: rec.receptorRfc,
    nombre: rec.receptorNombre || p.receptorNombre || "",
    codigoPostal: rec.codigoPostal || p.receptorCodigoPostal || "",
    regimenFiscalReceptor:
      rec.regimenFiscalReceptor || p.receptorRegimenFiscalReceptor || "",
    usoCfdi: rec.usoCfdi || p.receptorUsoCFDI || "",
  };
  return {
    emisorRfc,
    emisorRegimenFiscal,
    receptor,
    conceptos: p.conceptos.map(mapConcepto),
    formaPago: isPpd ? "99" : (p.formaPago ?? "01"),
    metodoPago: isPpd ? "PPD" : "PUE",
    moneda: p.moneda || "MXN",
    exportacion: "01",
    lugarExpedicion: p.lugarExpedicion ?? "",
  };
}
