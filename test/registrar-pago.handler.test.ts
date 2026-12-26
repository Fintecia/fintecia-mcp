import { afterEach, beforeEach, describe, expect, it, jest, type Mock } from "bun:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandlers } from "../src/handlers.js";
import { InMemoryFielProvider } from "../src/sat/fielProvider.js";
import { FileEmitidosStore } from "../src/sat/emision/emitidos-store.js";
import { FileIdempotencyStore } from "../src/sat/emision/idempotency.js";

// handlers.ts importa `./fiel/fiel.js` (para el razonSocial del cfdi_download),
// que arrastra nodecfdi (ESM-only). Lo stubeamos igual que fin/handlers.test.ts.
jest.mock("../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

const CER = readFileSync(path.resolve("test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve("test/fixtures/fiel.key"), "utf8");
const XML_INGRESO = readFileSync(
  path.resolve("test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);
const XML_REC = readFileSync(
  path.resolve("test/fixtures/cfdi-pago-40.xml"),
  "utf8",
);

const RFC = "ABC831011XYZ"; // RFC real del fiel.cer de test
const INGRESO_UUID = "6128396f-c09b-4ec6-8697-43d6e6ec1e51";
const REC_UUID = "44444444-4444-4444-4444-444444444444";

// El fixture de ingreso es PUE; lo convertimos a PPD (MetodoPago=PPD +
// FormaPago=99) para representar una factura PPD pagable en el store de
// emitidos, tal como la guarda `procesarCfdiEmitido`.
const XML_PPD = XML_INGRESO.replace('MetodoPago="PUE"', 'MetodoPago="PPD"').replace(
  'FormaPago="01"',
  'FormaPago="99"',
);

const input = {
  emisorRfc: RFC,
  facturaPpdUuid: INGRESO_UUID,
  fechaPago: "2026-12-22",
  formaDePagoP: "03",
  monedaP: "MXN",
  monto: 1000,
};

// Mock del fetch que distingue el perfil (razón social, best-effort) del stamp
// (timbre vía backend). `registrarPago` no hace email ni upload del extracto.
function makeFetchFn(): Mock {
  return jest.fn(async (url: unknown) => {
    const u = String(url);
    if (u.endsWith("/api/v1/mcp/profile")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ uid: "u1", taxpayers: [] }),
      } as unknown as Response;
    }
    if (u.endsWith("/api/v1/mcp/stamp")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          uuid: REC_UUID,
          xmlBase64: Buffer.from(XML_REC, "utf8").toString("base64"),
        }),
      } as unknown as Response;
    }
    throw new Error(`unexpected fetch: ${u}`);
  });
}

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("fintecia_registrar_pago handler", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "registrar-pago-handler-"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("emite el REC del pago, lo guarda local y devuelve el uuid", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "test-password" }, "csd");

    const emitidosStore = new FileEmitidosStore(dir);
    await emitidosStore.save(INGRESO_UUID, XML_PPD, "2024-01-15T10:30:00");

    const fetchFn = makeFetchFn();

    const handlers = createHandlers({
      fielProvider,
      emitidosStore,
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
      idempotencyStore: new FileIdempotencyStore(path.join(dir, "idem.json")),
    });

    const result = JSON.parse(
      text(await handlers.get("fintecia_registrar_pago")!(input)),
    );

    expect(result.uuid).toBe(REC_UUID);
    expect(result.idempotentReplay).toBe(false);
    expect(result.status).toBe("timbre_ok");
    // El REC se guardó local (mismo mes que la factura PPD).
    expect(await emitidosStore.list("2024-01")).toContain(`${REC_UUID}.xml`);

    // Dos llamadas: perfil (razón social, best-effort) → stamp.
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const [stampUrl, stampInit] = fetchFn.mock.calls[1] as unknown as [
      string,
      RequestInit,
    ];
    expect(stampUrl).toBe("https://api.example/api/v1/mcp/stamp");
    expect(stampInit.headers).toMatchObject({ authorization: "Bearer token" });
    const stampBody = JSON.parse(String(stampInit.body)) as {
      taxpayerRfc: string;
      xmlBase64: string;
    };
    expect(stampBody.taxpayerRfc).toBe(RFC);
    // El XML sellado es un comprobante P con el docto derivado (parcialidad 1).
    const xml = Buffer.from(stampBody.xmlBase64, "base64").toString("utf8");
    expect(xml).toContain('TipoDeComprobante="P"');
    expect(xml).toContain(`IdDocumento="${INGRESO_UUID}"`);
    expect(xml).toContain('NumParcialidad="1"');
  });

  it("lanza si la factura PPD no existe en el store (sin timbrar)", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "test-password" }, "csd");
    const fetchFn = makeFetchFn();

    const handlers = createHandlers({
      fielProvider,
      emitidosStore: new FileEmitidosStore(dir),
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
      idempotencyStore: new FileIdempotencyStore(path.join(dir, "idem.json")),
    });

    await expect(
      handlers.get("fintecia_registrar_pago")!(input),
    ).rejects.toThrow(/No se encontró la factura PPD/);
    // Falla antes de resolver el perfil o timbrar.
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("lanza si no hay CSD registrado para el RFC", async () => {
    const emitidosStore = new FileEmitidosStore(dir);
    await emitidosStore.save(INGRESO_UUID, XML_PPD, "2024-01-15T10:30:00");
    const fetchFn = makeFetchFn();

    const handlers = createHandlers({
      fielProvider: new InMemoryFielProvider(), // vacío
      emitidosStore,
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
      idempotencyStore: new FileIdempotencyStore(path.join(dir, "idem.json")),
    });

    await expect(
      handlers.get("fintecia_registrar_pago")!(input),
    ).rejects.toThrow(/No hay CSD registrado/);
  });
});
