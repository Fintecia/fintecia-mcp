import { describe, expect, test } from "bun:test";
import { runAutoEmit } from "../../src/fin/autoEmitRun.js";
import { buildFacturarInputFromRecurring } from "../../src/fin/autoEmit.js";
import type { RecurringInvoiceWire } from "../../src/fin/recurringClient.js";
import type { EmitirFacturaResult } from "../../src/sat/emision/emitirFactura.js";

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

const WIRE: RecurringInvoiceWire = {
  id: "r1",
  taxpayerId: "tp",
  emisorRfc: "EMIS123456789",
  receptorRfc: "XAXX010101000",
  receptorNombre: "ACME SA de CV",
  codigoPostal: "01234",
  regimenFiscalReceptor: "601",
  usoCfdi: "G03",
  monto: 1160,
  concepto: "Suscripción",
  frequency: "mensual",
  dayOfMonth: 15,
  autoEmit: true,
  paused: false,
  estado: "due",
  nextDueDate: "2027-01-15",
  prefill: PREFILL,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function result(uuid = "uuid-1", replay = false): EmitirFacturaResult {
  if (replay) return { idempotentReplay: true, uuid, total: 1160 };
  return {
    idempotentReplay: false,
    uuid,
    xmlTimbrado: "<x/>",
    localPath: "/tmp/x.xml",
    extracto: { uuid, fecha: "2027-01-15", total: 1160 } as never,
    pdf: null,
    pdfError: null,
    emailStatus: "skipped",
    emailError: null,
    uploadStatus: "ok",
    uploadError: null,
    serie: "A",
    folio: "1",
  };
}

describe("runAutoEmit (motor único S11)", () => {
  test("emite el lote due vía emitirFactura + claim atómico", async () => {
    const claimed: string[] = [];
    let capturedInput: { receptor: { rfc: string } } | null = null;
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [WIRE],
        claim: async (_rfc, id) => {
          claimed.push(id);
        },
      },
      emitirFactura: async (input, idemKey) => {
        capturedInput = input as never;
        expect(idemKey).toBe("auto-emit:EMIS123456789:r1:2027-01-15");
        return result();
      },
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
    });
    expect(res.results).toEqual([
      { id: "r1", receptorRfc: "XAXX010101000", status: "emitted", uuid: "uuid-1" },
    ]);
    expect(claimed).toEqual(["r1"]);
    expect(capturedInput?.receptor.rfc).toBe("XAXX010101000");
  });

  test("skip_no_regimen si no resuelve el régimen", async () => {
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: { listDue: async () => [WIRE], claim: async () => {} },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => null,
    });
    expect(res.results[0].status).toBe("skip_no_regimen");
  });

  test("skip_no_prefill si la recurrente no tiene conceptos", async () => {
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [{ ...WIRE, prefill: { ...PREFILL, conceptos: [] } }],
        claim: async () => {},
      },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
    });
    expect(res.results[0].status).toBe("skip_no_prefill");
  });

  test("idempotentReplay no vuelve a claim (ya emitida este ciclo)", async () => {
    let claimed = 0;
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [WIRE],
        claim: async () => {
          claimed += 1;
        },
      },
      emitirFactura: async () => result("uuid-1", true),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
    });
    expect(res.results[0].status).toBe("emitted");
    expect(claimed).toBe(0);
  });

  test("un error de emisión no rompe el lote", async () => {
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: { listDue: async () => [WIRE], claim: async () => {} },
      emitirFactura: async () => {
        throw new Error("PAC unavailable");
      },
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
    });
    expect(res.results[0].status).toBe("error");
    expect(res.results[0].error).toBe("PAC unavailable");
  });

  test("emite recurring_due_expired para una due vencida (buffer pasado, S9)", async () => {
    const events: string[] = [];
    await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: { listDue: async () => [WIRE], claim: async () => {} },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
      now: () => new Date("2027-02-01T00:00:00Z"),
      notify: (event) => {
        events.push(event);
      },
    });
    expect(events).toContain("recurring_due_expired");
  });

  test("NO emite recurring_due_expired dentro del buffer", async () => {
    const events: string[] = [];
    await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: { listDue: async () => [WIRE], claim: async () => {} },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
      now: () => new Date("2027-01-20T00:00:00Z"),
      notify: (event) => {
        events.push(event);
      },
    });
    expect(events).not.toContain("recurring_due_expired");
  });

  test("onlyId emite solo la recurrente pedida (aprobación individual, S8)", async () => {
    const other = { ...WIRE, id: "r2", receptorRfc: "XAXX010101001" };
    const claimed: string[] = [];
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [WIRE, other],
        claim: async (_rfc, id) => {
          claimed.push(id);
        },
      },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
      now: () => new Date("2027-01-20T00:00:00Z"),
      onlyId: "r2",
    });
    expect(res.results).toEqual([
      { id: "r2", receptorRfc: "XAXX010101001", status: "emitted", uuid: "uuid-1" },
    ]);
    expect(claimed).toEqual(["r2"]);
  });

  test("batch NO emite una due vencida (se decide una a una, S8)", async () => {
    const events: string[] = [];
    const claimed: string[] = [];
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [WIRE],
        claim: async (_rfc, id) => {
          claimed.push(id);
        },
      },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
      now: () => new Date("2027-02-01T00:00:00Z"),
      notify: (event) => {
        events.push(event);
      },
    });
    expect(res.results).toEqual([]);
    expect(claimed).toEqual([]);
    expect(events).toContain("recurring_due_expired");
  });

  test("onlyId emite una due vencida (emitir tarde explícito, S8)", async () => {
    const events: string[] = [];
    const claimed: string[] = [];
    const res = await runAutoEmit({
      taxpayerRfc: "EMIS123456789",
      backend: {
        listDue: async () => [WIRE],
        claim: async (_rfc, id) => {
          claimed.push(id);
        },
      },
      emitirFactura: async () => result(),
      emitirDeps: {} as never,
      getRegimenFiscal: async () => "606",
      now: () => new Date("2027-02-01T00:00:00Z"),
      notify: (event) => {
        events.push(event);
      },
      onlyId: "r1",
    });
    expect(res.results).toEqual([
      { id: "r1", receptorRfc: "XAXX010101000", status: "emitted", uuid: "uuid-1" },
    ]);
    expect(claimed).toEqual(["r1"]);
    expect(events).toContain("recurring_due_expired");
  });
});

describe("buildFacturarInputFromRecurring", () => {
  test("mapea prefill + receptor a FacturarInput", () => {
    const input = buildFacturarInputFromRecurring(WIRE, "EMIS123456789", "606")!;
    expect(input.emisorRfc).toBe("EMIS123456789");
    expect(input.emisorRegimenFiscal).toBe("606");
    expect(input.receptor.rfc).toBe("XAXX010101000");
    expect(input.conceptos).toHaveLength(1);
    expect(input.metodoPago).toBe("PUE");
    expect(input.formaPago).toBe("03");
  });

  test("sin conceptos → null", () => {
    expect(
      buildFacturarInputFromRecurring({ ...WIRE, prefill: { ...PREFILL, conceptos: [] } }, "E", "606"),
    ).toBeNull();
    expect(buildFacturarInputFromRecurring({ ...WIRE, prefill: undefined }, "E", "606")).toBeNull();
  });
});
