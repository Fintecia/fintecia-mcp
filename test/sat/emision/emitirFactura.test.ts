import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { emitirFactura } from "../../../src/sat/emision/emitirFactura.js";
import { InMemoryFielProvider } from "../../../src/sat/fielProvider.js";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";
import { FileIdempotencyStore } from "../../../src/sat/emision/idempotency.js";
import { FileFolioStore } from "../../../src/fin/folioStore.js";
import { FileRecurringStore } from "../../../src/fin/recurringStore.js";
import type { FacturarInput } from "../../../src/sat/emision/facturar.js";

const CER = readFileSync(path.resolve("test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve("test/fixtures/fiel.key"), "utf8");
const XML_TIMBRADO = readFileSync(
  path.resolve("test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);
const UUID = "6128396f-c09b-4ec6-8697-43d6e6ec1e51";
const RFC = "ABC831011XYZ";

const input: FacturarInput = {
  emisorRfc: RFC,
  emisorRegimenFiscal: "601",
  receptor: {
    rfc: "CCC010101CCC",
    nombre: "CLIENTE SA DE CV",
    codigoPostal: "97000",
    regimenFiscalReceptor: "601",
    usoCfdi: "G03",
  },
  conceptos: [
    {
      claveProdServ: "84111500",
      cantidad: 2,
      claveUnidad: "E48",
      descripcion: "Servicio de desarrollo",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        { impuesto: "002", tipoFactor: "Tasa", tasaOCuota: 0.16, base: 2000, importe: 320 },
      ],
    },
  ],
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  exportacion: "01",
  lugarExpedicion: "97000",
};

describe("emitirFactura (orquestación compartida)", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "emitir-factura-"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function makeDeps() {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "test-password" }, "csd");
    return {
      fielProvider,
      folioStore: new FileFolioStore(path.join(dir, "folio.json")),
      idempotencyStore: new FileIdempotencyStore(path.join(dir, "idem.json")),
      recurringStore: new FileRecurringStore(path.join(dir, "recurring.json")),
      emitidosStore: new FileEmitidosStore(dir),
    };
  }

  it("asigna Serie/Folio del folioStore ANTES de sellar (no vacíos)", async () => {
    const deps = makeDeps();
    let sealedXml = "";
    const emitted: Array<[string, Record<string, unknown> | undefined]> = [];

    const result = await emitirFactura(input, undefined, {
      facturarDeps: {
        loadFiel: (rfc, tipo) => deps.fielProvider.load(rfc, tipo),
        stamp: async (xml: string) => {
          sealedXml = xml;
          return { uuid: UUID, xmlTimbrado: XML_TIMBRADO };
        },
        emitidosStore: deps.emitidosStore,
      },
      folioStore: deps.folioStore,
      idempotencyStore: deps.idempotencyStore,
      recurringStore: deps.recurringStore,
      emit: (event, data) => {
        emitted.push([event, data]);
      },
      backend: {},
    });

    if (result.idempotentReplay) throw new Error("no debería ser replay");

    // El XML sellado que va al PAC lleva Serie/Folio poblados (default A/1).
    expect(sealedXml).toContain('Serie="A"');
    expect(sealedXml).toContain('Folio="1"');
    expect(sealedXml).not.toContain('Serie=""');
    expect(sealedXml).not.toContain('Folio=""');

    expect(result.serie).toBe("A");
    expect(result.folio).toBe("1");

    // Evento invoice_issued (primer receptor → is_new_receptor: true) con origin manual.
    expect(emitted).toEqual([["invoice_issued", { origin: "manual", is_new_receptor: true }]]);
  });

  it("etiqueta data.origin auto cuando el caller lo pide (S5)", async () => {
    const deps = makeDeps();
    const emitted: Array<[string, Record<string, unknown> | undefined]> = [];

    const result = await emitirFactura(input, undefined, {
      facturarDeps: {
        loadFiel: (rfc, tipo) => deps.fielProvider.load(rfc, tipo),
        stamp: async () => ({ uuid: UUID, xmlTimbrado: XML_TIMBRADO }),
        emitidosStore: deps.emitidosStore,
      },
      folioStore: deps.folioStore,
      idempotencyStore: deps.idempotencyStore,
      recurringStore: deps.recurringStore,
      emit: (event, data) => {
        emitted.push([event, data]);
      },
      origin: "auto",
      backend: {},
    });

    expect(result.idempotentReplay).toBe(false);
    expect(emitted).toEqual([["invoice_issued", { origin: "auto", is_new_receptor: true }]]);
  });

  it("IGNORA el serie/folio que manda el caller (control interno)", async () => {
    const deps = makeDeps();
    let sealedXml = "";

    const result = await emitirFactura(
      { ...input, serie: "ZZZ", folio: "999" },
      undefined,
      {
        facturarDeps: {
          loadFiel: (rfc, tipo) => deps.fielProvider.load(rfc, tipo),
          stamp: async (xml: string) => {
            sealedXml = xml;
            return { uuid: UUID, xmlTimbrado: XML_TIMBRADO };
          },
          emitidosStore: deps.emitidosStore,
        },
        folioStore: deps.folioStore,
        idempotencyStore: deps.idempotencyStore,
        recurringStore: deps.recurringStore,
        backend: {},
      },
    );

    if (result.idempotentReplay) throw new Error("no debería ser replay");

    // El caller no puede imponer su serie/folio: siempre sale del folioStore.
    expect(sealedXml).toContain('Serie="A"');
    expect(sealedXml).toContain('Folio="1"');
    expect(sealedXml).not.toContain("ZZZ");
    expect(sealedXml).not.toContain("999");
  });

  it("replay idempotente no re-timbra ni re-asigna folio", async () => {
    const deps = makeDeps();
    await deps.idempotencyStore.set("key-1", { uuid: UUID, total: 2171.2 });

    let stamped = 0;
    let folioCalls = 0;
    const result = await emitirFactura(input, "key-1", {
      facturarDeps: {
        loadFiel: (rfc, tipo) => deps.fielProvider.load(rfc, tipo),
        stamp: async (xml: string) => {
          stamped += 1;
          return { uuid: UUID, xmlTimbrado: XML_TIMBRADO };
        },
        emitidosStore: deps.emitidosStore,
      },
      folioStore: {
        nextFolio: async () => {
          folioCalls += 1;
          return { serie: "A", folio: "1" };
        },
        getSerie: async () => "A",
        configure: async () => {},
      },
      idempotencyStore: deps.idempotencyStore,
      recurringStore: deps.recurringStore,
      backend: {},
    });

    expect(result.idempotentReplay).toBe(true);
    expect(stamped).toBe(0);
    // El replay corta ANTES del foliado: no consume un folio.
    expect(folioCalls).toBe(0);
  });
});
