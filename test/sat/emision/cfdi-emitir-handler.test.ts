import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandlers } from "../../../src/handlers.js";
import { InMemoryFielProvider } from "../../../src/sat/fielProvider.js";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";
import { FileIdempotencyStore } from "../../../src/sat/emision/idempotency.js";
import type { PacTimbrePort } from "../../../src/sat/timbre/types.js";

// handlers.ts importa `./fiel/fiel.js` (para el razonSocial del cfdi_download),
// que arrastra nodecfdi (ESM-only). Lo stubeamos igual que fin/handlers.test.ts.
jest.mock("../../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

const CER = readFileSync(path.resolve("test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve("test/fixtures/fiel.key"), "utf8");
const XML_TIMBRADO = readFileSync(
  path.resolve("test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);
const UUID = "6128396f-c09b-4ec6-8697-43d6e6ec1e51";
const RFC = "ABC831011XYZ"; // RFC real del fiel.cer de test

const fakePac: PacTimbrePort = {
  name: "fake",
  costPerTimbre: 1,
  async ping() {
    return { healthy: true, latencyMs: 1, checkedAt: new Date() };
  },
  async stamp() {
    return { uuid: UUID, xmlTimbrado: XML_TIMBRADO };
  },
};

const input = {
  emisorRfc: RFC,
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

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("cfdi_emitir handler (T10)", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "emitir-handler-"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("emite, sube el extracto y devuelve uuid + status", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "" }, "csd");

    const fetchFn = jest.fn(async (url: unknown) => {
      if (String(url).endsWith("/send-invoice-email")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, sent: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ accepted: 1, rejected: [] }) };
    });

    const handlers = createHandlers({
      fielProvider,
      pacs: [fakePac],
      emitidosStore: new FileEmitidosStore(dir),
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = JSON.parse(text(await handlers.get("cfdi_emitir")!(input)));

    expect(result.uuid).toBe(UUID);
    expect(result.status).toBe("timbre_ok");
    expect(result.emisorRfc).toBe(RFC);
    expect(result.receptorRfc).toBe("AAA010101AAA");
    expect(result.total).toBe(2171.2);

    // T11: el PDF se generó y quedó junto al XML (mismo mes/uuid, .pdf).
    expect(result.pdfPath).toContain(path.join("2024-01", `${UUID}.pdf`));
    const pdfBytes = await readFile(result.pdfPath);
    expect(pdfBytes.subarray(0, 4).toString("ascii")).toBe("%PDF");

    // El extracto se subió al backend y el email post-timbrado se intentó.
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // Paso 1 (email, va ANTES del upload): pasa receptorRfc, no emails.
    const [emailUrl, emailInit] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(emailUrl).toBe("https://api.example/api/v1/mcp/send-invoice-email");
    expect(result.emailStatus).toBe("sent");
    expect(JSON.parse(String(emailInit.body))).toMatchObject({
      taxpayerRfc: RFC,
      receptorRfc: "AAA010101AAA",
    });

    // Paso 2 (upload del extracto): una sola vez.
    const [uploadUrl, uploadInit] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(uploadUrl).toBe("https://api.example/api/v1/mcp/cfdi/upload");
    expect(uploadInit.headers).toMatchObject({ authorization: "Bearer token" });
    expect(JSON.parse(String(uploadInit.body))).toMatchObject({
      taxpayerRfc: RFC,
      cfdis: [{ emisorRfc: "XAXX010101000" }],
    });
  });

  it("lanza si no hay CSD registrado (no sube nada)", async () => {
    const fetchFn = jest.fn();
    const handlers = createHandlers({
      fielProvider: new InMemoryFielProvider(), // vacío
      pacs: [fakePac],
      emitidosStore: new FileEmitidosStore(dir),
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(handlers.get("cfdi_emitir")!(input)).rejects.toThrow(
      /No hay CSD registrado/,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("no lanza si el upload falla (devuelve uuid + uploadStatus failed)", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "" }, "csd");

    const fetchFn = jest.fn(async () => {
      throw new Error("network down");
    });

    const handlers = createHandlers({
      fielProvider,
      pacs: [fakePac],
      emitidosStore: new FileEmitidosStore(dir),
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = JSON.parse(text(await handlers.get("cfdi_emitir")!(input)));

    // El CFDI ya está timbrado: no lanza, reporta el fallo del upload.
    expect(result.uuid).toBe(UUID);
    expect(result.status).toBe("timbre_ok");
    expect(result.uploadStatus).toBe("failed");
    expect(result.uploadError).toBeTruthy();
  });

  it("replay idempotente: el mismo key no re-timbra", async () => {
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set(RFC, { cer: CER, key: KEY, password: "" }, "csd");

    const idemDir = mkdtempSync(path.join(tmpdir(), "idem-handler-"));
    const idempotencyStore = new FileIdempotencyStore(path.join(idemDir, "idem.json"));

    const fetchFn = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ accepted: 1, rejected: [] }),
    }));

    const handlers = createHandlers({
      fielProvider,
      pacs: [fakePac],
      emitidosStore: new FileEmitidosStore(dir),
      idempotencyStore,
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const key = "idem-key-1";
    const first = JSON.parse(
      text(await handlers.get("cfdi_emitir")!({ ...input, idempotencyKey: key })),
    );
    const second = JSON.parse(
      text(await handlers.get("cfdi_emitir")!({ ...input, idempotencyKey: key })),
    );

    expect(first.uuid).toBe(UUID);
    expect(second.uuid).toBe(UUID);
    expect(second.idempotentReplay).toBe(true);
    // Solo subió el extracto UNA vez y el email UNA vez (el replay no re-emite).
    expect(fetchFn).toHaveBeenCalledTimes(2);

    rmSync(idemDir, { recursive: true, force: true });
  });
});
