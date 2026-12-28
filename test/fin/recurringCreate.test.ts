import { describe, expect, test } from "bun:test";
import {
  buildCreateFromFactura,
  buildCreateFromPrefill,
  frequencyFromIntervalDays,
  facturaTotal,
} from "../../src/fin/recurringCreate.js";
import type { FacturarInput } from "../../src/sat/emision/facturar.js";
import type { RecurringInvoicePrefill } from "../../src/fin/recurringStore.js";

const FACTURA: FacturarInput = {
  emisorRfc: "EKU9003173C9",
  emisorRegimenFiscal: "606",
  receptor: {
    rfc: "XAXX010101000",
    nombre: "ACME SA de CV",
    codigoPostal: "01234",
    regimenFiscalReceptor: "601",
    usoCfdi: "G03",
  },
  conceptos: [
    {
      claveProdServ: "84111506",
      cantidad: 1,
      claveUnidad: "E48",
      descripcion: "Retainer mensual",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
      ],
      retenciones: [],
    },
  ],
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  exportacion: "01",
  lugarExpedicion: "01000",
};

const PREFILL: RecurringInvoicePrefill = {
  receptorNombre: "ACME SA de CV",
  receptorCodigoPostal: "01234",
  receptorRegimenFiscalReceptor: "601",
  receptorUsoCFDI: "G03",
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  lugarExpedicion: "01000",
  conceptos: [
    {
      claveProdServ: "84111506",
      cantidad: 1,
      claveUnidad: "E48",
      descripcion: "Retainer mensual",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 },
      ],
      retenciones: [],
    },
  ],
};

describe("facturaTotal", () => {
  test("suma subtotal + traslados - retenciones", () => {
    expect(facturaTotal(FACTURA)).toBe(1160);
  });

  test("concepto exento no suma traslado", () => {
    const factura: FacturarInput = {
      ...FACTURA,
      conceptos: [
        {
          claveProdServ: "84111506",
          cantidad: 1,
          claveUnidad: "E48",
          descripcion: "Exento",
          valorUnitario: 500,
          objetoImp: "01",
          traslados: [],
          retenciones: [],
        },
      ],
    };
    expect(facturaTotal(factura)).toBe(500);
  });
});

describe("buildCreateFromFactura (S2 — nueva factura → recurrente)", () => {
  test("mapea receptor, concepto, monto y prefill con defaults de agenda", () => {
    const payload = buildCreateFromFactura(FACTURA);
    expect(payload.receptorRfc).toBe("XAXX010101000");
    expect(payload.receptorNombre).toBe("ACME SA de CV");
    expect(payload.codigoPostal).toBe("01234");
    expect(payload.regimenFiscalReceptor).toBe("601");
    expect(payload.usoCfdi).toBe("G03");
    expect(payload.concepto).toBe("Retainer mensual");
    expect(payload.monto).toBe(1160);
    expect(payload.frequency).toBe("mensual");
    expect(payload.dayOfMonth).toBe(15);
    expect(payload.autoEmit).toBe(false);
    expect(payload.prefill?.receptorNombre).toBe("ACME SA de CV");
    expect(payload.prefill?.conceptos).toHaveLength(1);
  });

  test("defaults de agenda son configurables por el caller", () => {
    const payload = buildCreateFromFactura(FACTURA, {
      frequency: "trimestral",
      dayOfMonth: 10,
      autoEmit: true,
    });
    expect(payload.frequency).toBe("trimestral");
    expect(payload.dayOfMonth).toBe(10);
    expect(payload.autoEmit).toBe(true);
  });

  test("concepto vacío (sin conceptos) → concepto '' y monto 0", () => {
    const payload = buildCreateFromFactura({ ...FACTURA, conceptos: [] });
    expect(payload.concepto).toBe("");
    expect(payload.monto).toBe(0);
  });
});

describe("buildCreateFromPrefill (S1 — emitida/sugerencia → recurrente)", () => {
  test("mapea el prefill detectado con frecuencia derivada del intervalo", () => {
    const payload = buildCreateFromPrefill(PREFILL, "XAXX010101000", 1160, {
      frequency: "quincenal",
      dayOfMonth: 1,
    });
    expect(payload.receptorRfc).toBe("XAXX010101000");
    expect(payload.receptorNombre).toBe("ACME SA de CV");
    expect(payload.monto).toBe(1160);
    expect(payload.frequency).toBe("quincenal");
    expect(payload.prefill).toEqual(PREFILL);
  });
});

describe("frequencyFromIntervalDays", () => {
  test("mapea el intervalo detectado a frecuencia natural", () => {
    expect(frequencyFromIntervalDays(15)).toBe("quincenal");
    expect(frequencyFromIntervalDays(30)).toBe("mensual");
    expect(frequencyFromIntervalDays(90)).toBe("trimestral");
    expect(frequencyFromIntervalDays(365)).toBe("anual");
  });

  test("intervalo no reconocido → mensual (default)", () => {
    expect(frequencyFromIntervalDays(7)).toBe("mensual");
    expect(frequencyFromIntervalDays(0)).toBe("mensual");
  });
});
