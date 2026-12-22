import { describe, expect, test } from "bun:test";
import {
  prefillTotal,
  isDueForAutoEmit,
  buildAutoEmitInput,
  driftExceeds,
} from "../../src/fin/autoEmit.js";
import type { RecurringInvoiceRecord, RecurringInvoicePrefill } from "../../src/fin/recurringStore.js";

const PREFILL: RecurringInvoicePrefill = {
  receptorNombre: "ACME SA de CV",
  receptorCodigoPostal: "01234",
  receptorRegimenFiscalReceptor: "601",
  receptorUsoCFDI: "G03",
  formaPago: "03",
  metodoPago: "PPD",
  moneda: "MXN",
  lugarExpedicion: "01000",
  conceptos: [
    {
      claveProdServ: "84111506",
      cantidad: 1,
      claveUnidad: "E48",
      descripcion: "Suscripción mensual",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
      ],
      retenciones: [
        { impuesto: "001", tipoFactor: "Tasa", tasaOCuota: 0.1, base: 1000, importe: 100 },
      ],
    },
  ],
};

function rec(over: Partial<RecurringInvoiceRecord> = {}): RecurringInvoiceRecord {
  return {
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1060,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
    prefill: PREFILL,
    autoEmit: true,
    ...over,
  };
}

describe("prefillTotal", () => {
  test("subtotal + traslados - retenciones", () => {
    expect(prefillTotal(PREFILL)).toBe(1060); // 1000 + 160 - 100
  });
});

describe("isDueForAutoEmit", () => {
  test("vencida y sin emitir → true", () => {
    const now = new Date("2027-01-02T00:00:00Z"); // lastDate 2026-12-01 + 30d = 2026-12-31
    expect(isDueForAutoEmit(rec(), now)).toBe(true);
  });

  test("no vencida aún → false", () => {
    const now = new Date("2026-12-15T00:00:00Z");
    expect(isDueForAutoEmit(rec(), now)).toBe(false);
  });

  test("ya emitida este ciclo → false (idempotencia)", () => {
    const now = new Date("2027-01-10T00:00:00Z");
    expect(isDueForAutoEmit(rec({ lastEmittedDate: "2027-01-01" }), now)).toBe(false);
  });

  test("autoEmit OFF → false", () => {
    const now = new Date("2027-01-02T00:00:00Z");
    expect(isDueForAutoEmit(rec({ autoEmit: false }), now)).toBe(false);
  });
});

describe("buildAutoEmitInput", () => {
  test("mapea prefill → FacturarInput (PPD → formaPago 99)", () => {
    const input = buildAutoEmitInput(rec(), "EMIS123456789", "606");
    expect(input).not.toBeNull();
    expect(input!.emisorRfc).toBe("EMIS123456789");
    expect(input!.receptor.rfc).toBe("XAXX010101000");
    expect(input!.receptor.nombre).toBe("ACME SA de CV");
    expect(input!.metodoPago).toBe("PPD");
    expect(input!.formaPago).toBe("99");
    expect(input!.conceptos).toHaveLength(1);
    expect(input!.conceptos[0].traslados).toEqual([
      { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
    ]);
    expect(input!.conceptos[0].retenciones).toEqual([
      { impuesto: "001", tipoFactor: "Tasa", tasaOCuota: 0.1, base: 1000, importe: 100 },
    ]);
  });

  test("sin prefill → null", () => {
    expect(buildAutoEmitInput(rec({ prefill: undefined }), "E", "606")).toBeNull();
  });
});

describe("driftExceeds", () => {
  test("dentro de ±30% → false", () => {
    // total 1060, averageAmount 1060 → drift 0
    expect(driftExceeds(rec({ averageAmount: 1060 }))).toBe(false);
  });

  test("más de ±30% → true", () => {
    // total 1060 vs average 500 → drift 112%
    expect(driftExceeds(rec({ averageAmount: 500 }))).toBe(true);
  });

  test("sin prefill → true (no se puede auto-emitir)", () => {
    expect(driftExceeds(rec({ prefill: undefined }))).toBe(true);
  });
});
