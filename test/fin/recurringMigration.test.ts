import { describe, expect, test } from "bun:test";
import {
  buildMigratePayloads,
  migrateRecurring,
} from "../../src/fin/recurringMigration.js";
import type { RecurringState, RecurringInvoiceRecord } from "../../src/fin/recurringStore.js";

const PREFILL = {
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
      descripcion: "Retainer",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [{ impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 }],
      retenciones: [],
    },
  ],
};

function rec(overrides: Partial<RecurringInvoiceRecord> = {}): RecurringInvoiceRecord {
  return {
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1160,
    lastDate: "2026-12-15",
    confirmedAt: "2026-12-01T00:00:00Z",
    prefill: PREFILL,
    autoEmit: true,
    ...overrides,
  };
}

describe("buildMigratePayloads", () => {
  test("mapea confirmed → create con frecuencia derivada y día del mes de lastDate", () => {
    const state: RecurringState = { confirmed: [rec()], ignored: [], emitted: [] };
    const [p] = buildMigratePayloads(state);
    expect(p.receptorRfc).toBe("XAXX010101000");
    expect(p.receptorNombre).toBe("ACME SA de CV");
    expect(p.monto).toBe(1160);
    expect(p.frequency).toBe("mensual");
    expect(p.dayOfMonth).toBe(15);
    expect(p.autoEmit).toBe(true);
    expect(p.prefill).toEqual(PREFILL);
  });

  test("record sin prefill migra con concepto vacío y nombre vacío", () => {
    const state: RecurringState = { confirmed: [rec({ prefill: undefined })], ignored: [], emitted: [] };
    const [p] = buildMigratePayloads(state);
    expect(p.concepto).toBe("");
    expect(p.receptorNombre).toBe("");
    expect(p.prefill).toBeUndefined();
  });

  test("intervalDays 90 → trimestral", () => {
    const state: RecurringState = { confirmed: [rec({ intervalDays: 90 })], ignored: [], emitted: [] };
    expect(buildMigratePayloads(state)[0].frequency).toBe("trimestral");
  });
});

describe("migrateRecurring (idempotente S6)", () => {
  test("ya migrado → no crea nada y devuelve 0", async () => {
    let creates = 0;
    const n = await migrateRecurring({
      loadState: async () => ({ confirmed: [rec()], ignored: [], emitted: [] }),
      create: async () => {
        creates += 1;
      },
      isMigrated: async () => true,
      markMigrated: async () => {},
    });
    expect(n).toBe(0);
    expect(creates).toBe(0);
  });

  test("migra una vez: crea cada confirmed y marca migrated", async () => {
    const created: string[] = [];
    let marked = 0;
    const n = await migrateRecurring({
      loadState: async () => ({ confirmed: [rec()], ignored: [], emitted: [] }),
      create: async (p) => {
        created.push(p.receptorRfc);
      },
      isMigrated: async () => false,
      markMigrated: async () => {
        marked += 1;
      },
    });
    expect(n).toBe(1);
    expect(created).toEqual(["XAXX010101000"]);
    expect(marked).toBe(1);
  });
});
