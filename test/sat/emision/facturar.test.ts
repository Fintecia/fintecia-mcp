import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  facturar,
  formatSatFecha,
  type FacturarInput,
} from "../../../src/sat/emision/facturar.js";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";
import type { FielMaterial } from "../../../src/sat/fielProvider.js";

// Fixture CSD/FIEL de test (PKCS#8 PEM cifrado, password `test-password`) — ejercita el crypto real.
const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);
// CFDI timbrado real (fixture) que devuelve el PAC fake.
const XML_TIMBRADO = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);

const FIXTURE_UUID = "6128396f-c09b-4ec6-8697-43d6e6ec1e51";
const FIXTURE_RFC = "ABC831011XYZ"; // RFC real del fiel.cer de test

const material: FielMaterial = { cer: CER, key: KEY, password: "test-password" };

const input: FacturarInput = {
  emisorRfc: FIXTURE_RFC,
  emisorRegimenFiscal: "601",
  receptor: {
    rfc: "AAA010101AAA",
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
      descripcion: "Servicio de desarrollo de software",
      valorUnitario: 1000,
      objetoImp: "02",
      traslados: [
        {
          impuesto: "002",
          tipoFactor: "Tasa",
          tasaOCuota: 0.16,
          base: 2000,
          importe: 320,
        },
      ],
    },
  ],
  formaPago: "03",
  metodoPago: "PUE",
  moneda: "MXN",
  exportacion: "01",
  lugarExpedicion: "97000",
  serie: "A",
  folio: "1",
};

function fakeStamp(onStamp?: (xmlSellado: string) => void) {
  return async (xmlSellado: string) => {
    onStamp?.(xmlSellado);
    return { uuid: FIXTURE_UUID, xmlTimbrado: XML_TIMBRADO };
  };
}

describe("formatSatFecha (T10)", () => {
  it("formatea en hora local YYYY-MM-DDTHH:mm:ss", () => {
    const d = new Date(2026, 11, 3, 9, 5, 7); // 3-dic-2026 09:05:07 local
    expect(formatSatFecha(d)).toBe("2026-12-03T09:05:07");
  });

  it("pad de ceros en mes/hora/minuto/segundo", () => {
    const d = new Date(2026, 0, 5, 1, 2, 3);
    expect(formatSatFecha(d)).toBe("2026-01-05T01:02:03");
  });
});

describe("facturar (T10, flujo compuesto)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "facturar-"));
    store = new FileEmitidosStore(dir);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("genera → sella → valida → timbra → guarda → deriva extracto", async () => {
    let stamped: string | undefined;
    let loadedTipo: string | undefined;
    const result = await facturar(input, {
      loadFiel: async (_rfc, tipo) => {
        loadedTipo = tipo;
        return material;
      },
      stamp: fakeStamp((xml) => (stamped = xml)),
      emitidosStore: store,
      now: () => new Date(2026, 11, 3, 9, 5, 7),
    });

    // La emisión firma con el CSD, no la e-firma.
    expect(loadedTipo).toBe("csd");

    // El XML que llegó al PAC está sellado (Sello no vacío) y con el emisor del
    // CSD (no un RFC inventado).
    expect(stamped).toContain('Sello="');
    expect(stamped).not.toContain('Sello=""');
    expect(stamped).toContain(`Rfc="${FIXTURE_RFC}"`);
    expect(stamped).toContain('Nombre="Fintecia Test"');
    expect(stamped).toContain('Fecha="2026-12-03T09:05:07"');

    // Resultado: UUID + extracto del CFDI timbrado (el fixture) + ruta local.
    expect(result.uuid).toBe(FIXTURE_UUID);
    expect(result.extracto.emisorRfc).toBe("XAXX010101000");
    expect(result.localPath).toContain(path.join("2024-01", `${FIXTURE_UUID}.xml`));

    // La copia local quedó guardada por mes.
    expect(await store.list("2024-01")).toEqual([`${FIXTURE_UUID}.xml`]);
  });

  it("lanza si no hay CSD/FIEL registrado para el RFC (no timbra)", async () => {
    await expect(
      facturar(input, {
        loadFiel: async () => null,
        stamp: fakeStamp(),
        emitidosStore: store,
      }),
    ).rejects.toThrow(/No hay CSD registrado/);
  });

  it("lanza si el stamp falla (propaga el error del backend)", async () => {
    const failingStamp = async () => {
      throw new Error("stamp down");
    };

    await expect(
      facturar(input, {
        loadFiel: async () => material,
        stamp: failingStamp,
        emitidosStore: store,
      }),
    ).rejects.toThrow(/stamp down/);
  });

  it("usa el emisorNombre del perfil fiscal en el XML (no el CN)", async () => {
    let stamped: string | undefined;
    await facturar({ ...input, emisorNombre: "RAZON SOCIAL EXACTA S.A.S. DE C.V." }, {
      loadFiel: async () => material,
      stamp: fakeStamp((xml) => (stamped = xml)),
      emitidosStore: store,
      now: () => new Date(2026, 11, 3, 9, 5, 7),
    });

    expect(stamped).toContain('Nombre="RAZON SOCIAL EXACTA S.A.S. DE C.V."');
    expect(stamped).not.toContain('Nombre="Fintecia Test"');
  });

  it("cae al CN cuando emisorNombre viene vacío", async () => {
    let stamped: string | undefined;
    await facturar({ ...input, emisorNombre: "   " }, {
      loadFiel: async () => material,
      stamp: fakeStamp((xml) => (stamped = xml)),
      emitidosStore: store,
      now: () => new Date(2026, 11, 3, 9, 5, 7),
    });

    expect(stamped).toContain('Nombre="Fintecia Test"');
  });
});
