import { describe, expect, test } from "bun:test";
import { runAutoEmit } from "../../src/fin/autoEmitRun.js";
import type { RecurringStore, RecurringInvoiceRecord, RecurringState } from "../../src/fin/recurringStore.js";
import type { IdempotencyStore, IdempotencyRecord } from "../../src/sat/emision/idempotency.js";
import type { FacturarResult } from "../../src/sat/emision/facturar.js";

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
      descripcion: "Suscripción",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [{ impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 1000, importe: 160 }],
      retenciones: [],
    },
  ],
};

function makeStore(records: RecurringInvoiceRecord[]): RecurringStore & { state: RecurringState } {
  const store: RecurringStore & { state: RecurringState } = {
    state: { confirmed: records, ignored: [], emitted: [] },
    async load() { return this.state; },
    async confirm(rec) { this.state.confirmed = [...this.state.confirmed.filter((c) => c.receptorRfc !== rec.receptorRfc), rec]; return this.state; },
    async ignore(rfc) { this.state.confirmed = this.state.confirmed.filter((c) => c.receptorRfc !== rfc); return this.state; },
    async hasEmitted(rfc) { return this.state.emitted.includes(rfc); },
    async markEmitted(rfc) { if (!this.state.emitted.includes(rfc)) this.state.emitted.push(rfc); },
    async markAutoEmitted(rfc, date) { this.state.confirmed = this.state.confirmed.map((c) => (c.receptorRfc === rfc ? { ...c, lastEmittedDate: date } : c)); },
  };
  return store;
}

function makeIdempotency(): IdempotencyStore & { map: Map<string, IdempotencyRecord> } {
  const store: IdempotencyStore & { map: Map<string, IdempotencyRecord> } = {
    map: new Map(),
    async get(key) { return this.map.get(key) ?? null; },
    async set(key, rec) { this.map.set(key, rec); },
  };
  return store;
}

const RESULT: FacturarResult = {
  uuid: "uuid-1",
  xmlTimbrado: "<x/>",
  localPath: "/tmp/x.xml",
  extracto: { uuid: "uuid-1", fecha: "2027-01-02", total: 1160 } as never,
};

const BASE = {
  receptorRfc: "XAXX010101000",
  emisorRfc: "EMIS123456789",
  intervalDays: 30,
  averageAmount: 1160,
  lastDate: "2026-12-01",
  confirmedAt: "2026-12-22T00:00:00Z",
  prefill: PREFILL,
  autoEmit: true,
};

describe("runAutoEmit", () => {
  test("emite la factura vencida y setea lastEmittedDate", async () => {
    const store = makeStore([{ ...BASE }]);
    const idem = makeIdempotency();
    let facturarCalled = 0;
    const res = await runAutoEmit({
      recurringStore: store,
      facturar: async () => { facturarCalled += 1; return RESULT; },
      facturarDeps: {} as never,
      getRegimenFiscal: async () => "606",
      idempotencyStore: idem,
      now: () => new Date("2027-01-02T00:00:00Z"),
    });
    expect(facturarCalled).toBe(1);
    expect(res.results).toEqual([{ receptorRfc: "XAXX010101000", status: "emitted", uuid: "uuid-1" }]);
    expect(store.state.confirmed[0].lastEmittedDate).toBe("2027-01-02");
  });

  test("skippea por drift", async () => {
    const store = makeStore([{ ...BASE, averageAmount: 100 }]); // drift >30%
    let facturarCalled = 0;
    const res = await runAutoEmit({
      recurringStore: store,
      facturar: async () => { facturarCalled += 1; return RESULT; },
      facturarDeps: {} as never,
      getRegimenFiscal: async () => "606",
      idempotencyStore: makeIdempotency(),
      now: () => new Date("2027-01-02T00:00:00Z"),
    });
    expect(facturarCalled).toBe(0);
    expect(res.results[0].status).toBe("skip_drift");
  });

  test("no re-emite el mismo ciclo (idempotencia)", async () => {
    const store = makeStore([{ ...BASE, lastEmittedDate: "2027-01-01" }]);
    let facturarCalled = 0;
    const res = await runAutoEmit({
      recurringStore: store,
      facturar: async () => { facturarCalled += 1; return RESULT; },
      facturarDeps: {} as never,
      getRegimenFiscal: async () => "606",
      idempotencyStore: makeIdempotency(),
      now: () => new Date("2027-01-02T00:00:00Z"),
    });
    expect(facturarCalled).toBe(0);
    expect(res.results).toEqual([]);
  });

  test("inyecta la razón social del perfil en el FacturarInput (getEmisorNombre)", async () => {
    const store = makeStore([{ ...BASE }]);
    let captured: { emisorNombre?: string } | null = null;
    const res = await runAutoEmit({
      recurringStore: store,
      facturar: async (input) => { captured = input; return RESULT; },
      facturarDeps: {} as never,
      getRegimenFiscal: async () => "606",
      getEmisorNombre: async () => "EVOLUGITAL S.A.S. DE C.V.",
      idempotencyStore: makeIdempotency(),
      now: () => new Date("2027-01-02T00:00:00Z"),
    });
    expect(res.results[0].status).toBe("emitted");
    expect(captured?.emisorNombre).toBe("EVOLUGITAL S.A.S. DE C.V.");
  });
});
