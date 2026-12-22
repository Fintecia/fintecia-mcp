import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildPagoInput,
  registrarPago,
  SobrepagoError,
  type SaldoPago,
  type PagoSolicitud,
  type RegistrarPagoInput,
  type RegistrarPagoDeps,
} from "../../../src/sat/emision/pagar.js";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";
import type { IdempotencyStore, IdempotencyRecord } from "../../../src/sat/emision/idempotency.js";
import type { FielMaterial } from "../../../src/sat/fielProvider.js";

const CER = readFileSync(path.resolve(process.cwd(), "test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve(process.cwd(), "test/fixtures/fiel.key"), "utf8");
// REC timbrado (fixture) que devuelve el PAC fake.
const XML_TIMBRADO = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/cfdi-pago-40.xml"),
  "utf8",
);

const FIXTURE_REC_UUID = "44444444-4444-4444-4444-444444444444";
const FIXTURE_RFC = "ABC831011XYZ";
const material: FielMaterial = { cer: CER, key: KEY, password: "test-password" };

function makeIdempotency(): IdempotencyStore & { map: Map<string, IdempotencyRecord> } {
  const map = new Map<string, IdempotencyRecord>();
  return {
    map,
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, record) {
      map.set(key, record);
    },
  };
}

describe("buildPagoInput (derivación pura)", () => {
  const pago: PagoSolicitud = {
    fechaPago: "2026-12-22T10:00:00",
    formaDePagoP: "03",
    monedaP: "MXN",
    monto: 5000,
  };
  const saldo: SaldoPago = {
    idDocumento: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
    total: 10000,
    objetoImpDR: "02",
    pagosPrevios: [],
  };

  it("primer pago: NumParcialidad 1, ImpSaldoAnt = total, insoluto = total - monto", () => {
    const out = buildPagoInput(saldo, pago);
    const d = out.doctosRelacionados[0];
    expect(d.numParcialidad).toBe(1);
    expect(d.impSaldoAnt).toBe(10000);
    expect(d.impPagado).toBe(5000);
    expect(d.impSaldoInsoluto).toBe(5000);
    expect(d.idDocumento).toBe("AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE");
    expect(d.objetoImpDR).toBe("02");
    expect(d.monedaDR).toBe("MXN");
  });

  it("multi-pago: NumParcialidad = nº pagos previos + 1, saldo deriva de Σ pagos", () => {
    const out = buildPagoInput(
      { ...saldo, pagosPrevios: [5000, 2000] },
      { ...pago, monto: 1500 },
    );
    const d = out.doctosRelacionados[0];
    expect(d.numParcialidad).toBe(3);
    expect(d.impSaldoAnt).toBe(3000); // 10000 - 5000 - 2000
    expect(d.impPagado).toBe(1500);
    expect(d.impSaldoInsoluto).toBe(1500);
  });

  it("rechaza sobrepago (monto > saldo insoluto)", () => {
    expect(() =>
      buildPagoInput({ ...saldo, pagosPrevios: [5000] }, { ...pago, monto: 6000 }),
    ).toThrow(SobrepagoError);
  });

  it("acepta el pago exacto del saldo restante (insoluto 0)", () => {
    const out = buildPagoInput({ ...saldo, pagosPrevios: [5000] }, { ...pago, monto: 5000 });
    expect(out.doctosRelacionados[0].impSaldoInsoluto).toBe(0);
  });

  it("sin sobrepago por error de punto flotante (centavos)", () => {
    const out = buildPagoInput(
      { idDocumento: "X", total: 100.1, objetoImpDR: "02", pagosPrevios: [50.05] },
      { ...pago, monto: 50.05 },
    );
    const d = out.doctosRelacionados[0];
    expect(d.impSaldoAnt).toBe(50.05);
    expect(d.impSaldoInsoluto).toBe(0);
  });

  it("propaga equivalenciaDR y tipoCambioP del pago", () => {
    const out = buildPagoInput(saldo, {
      ...pago,
      monedaP: "USD",
      tipoCambioP: 20.5,
      equivalenciaDR: 20.5,
    });
    expect(out.tipoCambioP).toBe(20.5);
    expect(out.monedaP).toBe("USD");
    expect(out.doctosRelacionados[0].equivalenciaDR).toBe(20.5);
  });
});

describe("registrarPago (flujo compuesto)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "pagar-"));
    store = new FileEmitidosStore(dir);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const input: RegistrarPagoInput = {
    emisorRfc: FIXTURE_RFC,
    emisorRegimenFiscal: "601",
    facturaPpdUuid: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
    pago: { fechaPago: "2026-12-22T10:00:00", formaDePagoP: "03", monedaP: "MXN", monto: 5000 },
    exportacion: "01",
    lugarExpedicion: "97000",
    serie: "P",
    folio: "1",
    idempotencyKey: "pago-1",
  };

  function makeDeps(overrides?: Partial<RegistrarPagoDeps>): RegistrarPagoDeps {
    return {
      loadFiel: async (_rfc, _tipo) => material,
      loadFacturaPpd: async () => ({
        total: 10000,
        objetoImpDR: "02",
        receptor: {
          rfc: "AAA010101AAA",
          nombre: "CLIENTE SA DE CV",
          codigoPostal: "97000",
          regimenFiscalReceptor: "601",
          usoCfdi: "G03",
        },
      }),
      pagosPrevios: async () => [],
      stamp: async (xmlSellado) => ({ uuid: FIXTURE_REC_UUID, xmlTimbrado: XML_TIMBRADO }),
      emitidosStore: store,
      idempotency: makeIdempotency(),
      now: () => new Date(2026, 11, 22, 10, 0, 0),
      ...overrides,
    };
  }

  it("genera → sella → valida → timbra → guarda → deriva extracto", async () => {
    let stamped: string | undefined;
    let loadedTipo: string | undefined;
    const deps = makeDeps({
      loadFiel: async (_rfc, tipo) => {
        loadedTipo = tipo;
        return material;
      },
      stamp: async (xml) => {
        stamped = xml;
        return { uuid: FIXTURE_REC_UUID, xmlTimbrado: XML_TIMBRADO };
      },
    });
    const result = await registrarPago(input, deps);

    expect(result.idempotentReplay).toBe(false);
    if (!result.idempotentReplay) {
      // Emisión firma con el CSD.
      expect(loadedTipo).toBe("csd");
      // XML que llegó al PAC: comprobante P sellado con el emisor del CSD.
      expect(stamped).toContain('TipoDeComprobante="P"');
      expect(stamped).toContain('Sello="');
      expect(stamped).not.toContain('Sello=""');
      expect(stamped).toContain(`Rfc="${FIXTURE_RFC}"`);
      expect(stamped).toContain('Fecha="2026-12-22T10:00:00"');
      // Derivación del pago (numParcialidad 1, saldo 10000 → insoluto 5000).
      expect(stamped).toContain('NumParcialidad="1"');
      expect(stamped).toContain('ImpSaldoAnt="10000.00"');
      expect(stamped).toContain('ImpSaldoInsoluto="5000.00"');

      expect(result.uuid).toBe(FIXTURE_REC_UUID);
      expect(result.extracto.tipoDeComprobante).toBe("P");
      expect(result.extracto.pagosComplemento).not.toBeNull();
      expect(result.localPath).toContain(path.join("2024-01", `${FIXTURE_REC_UUID}.xml`));
      expect(await store.list("2024-01")).toEqual([`${FIXTURE_REC_UUID}.xml`]);
    }
  });

  it("idempotencia: el mismo key NO re-timbra (devuelve replay con el uuid guardado)", async () => {
    const idem = makeIdempotency();
    let stampCalls = 0;
    const deps = makeDeps({
      idempotency: idem,
      stamp: async (xml) => {
        stampCalls++;
        return { uuid: FIXTURE_REC_UUID, xmlTimbrado: XML_TIMBRADO };
      },
    });

    const first = await registrarPago(input, deps);
    const second = await registrarPago(input, deps);

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    if (second.idempotentReplay) {
      expect(second.uuid).toBe(FIXTURE_REC_UUID);
    }
    expect(stampCalls).toBe(1);
  });

  it("lanza si no hay CSD registrado para el RFC", async () => {
    const deps = makeDeps({ loadFiel: async () => null });
    await expect(registrarPago(input, deps)).rejects.toThrow(/No hay CSD registrado/);
  });

  it("lanza si la factura PPD no existe", async () => {
    const deps = makeDeps({ loadFacturaPpd: async () => null });
    await expect(registrarPago(input, deps)).rejects.toThrow(/No se encontró la factura PPD/);
  });

  it("rechaza sobrepago durante el flujo (propaga SobrepagoError)", async () => {
    const deps = makeDeps({
      pagosPrevios: async () => [7000], // saldo restante = 3000 < 5000
    });
    await expect(registrarPago(input, deps)).rejects.toThrow(SobrepagoError);
  });
});
